use futures_util::StreamExt;
use lapin::{
    options::{
        BasicAckOptions, BasicConsumeOptions, BasicNackOptions, BasicPublishOptions,
        ExchangeDeclareOptions, QueueBindOptions, QueueDeclareOptions,
    },
    types::{AMQPValue, FieldTable, ShortString},
    BasicProperties, Connection, ConnectionProperties, ExchangeKind,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::{mpsc, watch, Mutex};
use uuid::Uuid;

use crate::application::commands::{PayableCommands, RegisterInvoiceReceivableHandler};
use crate::domain::error::DomainError;

pub mod publisher;

pub use publisher::{MultiChannelTreasuryEventPublisher, NoopTreasuryEventPublisher};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SupplierInvoicePostedEvent {
    pub tenant_id: Uuid,
    pub internal_number: String,
    pub supplier_invoice_number: String,
    pub supplier_id: Option<String>,
    pub supplier_name: String,
    pub supplier_nif: Option<String>,
    pub currency: String,
    pub gross_total: rust_decimal::Decimal,
    pub withholding_rate: rust_decimal::Decimal,
    pub withholding_amount: rust_decimal::Decimal,
    pub net_payable: rust_decimal::Decimal,
    pub issue_date: chrono::NaiveDate,
    pub due_date: chrono::NaiveDate,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvoicePaymentEvent {
    pub invoice_id: Uuid,
    pub tenant_id: Uuid,
    pub document_number: String,
    pub document_type: String,
    pub payment_mechanism: Option<String>,
    pub gross_total: rust_decimal::Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvoiceReceivedPaymentEvent {
    pub tenant_id: Uuid,
    pub invoice_id: Uuid,
    pub payment_id: Uuid,
    pub amount: rust_decimal::Decimal,
}

pub struct TreasuryEventConsumer {
    rabbitmq_url: Option<String>,
    register_receivable_cmd: Arc<RegisterInvoiceReceivableHandler>,
    payable_cmd: Arc<PayableCommands>,
    sender: mpsc::Sender<InvoicePaymentEvent>,
    receiver: Mutex<mpsc::Receiver<InvoicePaymentEvent>>,
}

impl TreasuryEventConsumer {
    pub fn new(
        rabbitmq_url: Option<String>,
        register_receivable_cmd: Arc<RegisterInvoiceReceivableHandler>,
        payable_cmd: Arc<PayableCommands>,
    ) -> Self {
        let (sender, receiver) = mpsc::channel(1024);
        Self {
            rabbitmq_url,
            register_receivable_cmd,
            payable_cmd,
            sender,
            receiver: Mutex::new(receiver),
        }
    }

    pub fn sender(&self) -> mpsc::Sender<InvoicePaymentEvent> {
        self.sender.clone()
    }

    pub async fn dispatch(&self, event: InvoicePaymentEvent) -> Result<(), DomainError> {
        self.sender.send(event).await.map_err(|e| {
            DomainError::ValidationError(format!("Canal de eventos cheio ou indisponível: {}", e))
        })
    }

    pub async fn run_loop(&self, mut shutdown_rx: watch::Receiver<bool>) {
        if let Some(ref rmq) = self.rabbitmq_url {
            tracing::info!(
                endpoint = %rmq,
                exchange = "fiscal.events",
                queue = "treasury.invoice_issued",
                "Consumidor AMQP de tesouraria configurado para RabbitMQ"
            );

            let rmq_url = rmq.clone();
            let command = self.register_receivable_cmd.clone();
            let payable_cmd = self.payable_cmd.clone();
            let mut amqp_shutdown_rx = shutdown_rx.clone();

            tokio::spawn(async move {
                Self::run_rabbitmq_listener(rmq_url, command, payable_cmd, &mut amqp_shutdown_rx)
                    .await;
            });
        }

        loop {
            tokio::select! {
                Ok(()) = shutdown_rx.changed() => {
                    if *shutdown_rx.borrow() {
                        tracing::info!("Consumidor de eventos de tesouraria a encerrar...");
                        break;
                    }
                }
                event_opt = async {
                    let mut rx = self.receiver.lock().await;
                    rx.recv().await
                } => {
                    match event_opt {
                        Some(event) => {
                            let tenant_id = event.tenant_id;
                            let result = crate::config::with_tenant_context(
                                Some(tenant_id),
                                Self::register_invoice_receivable(
                                    &self.register_receivable_cmd,
                                    &event,
                                ),
                            )
                            .await;
                            match result {
                                Ok(()) => tracing::info!(
                                    document = %event.document_number,
                                    total = %event.gross_total,
                                    "Fatura registada como crédito por liquidar na tesouraria"
                                ),
                                Err(err) => tracing::warn!(
                                    document = %event.document_number,
                                    error = %err,
                                    "Falha ao registar fatura como crédito por liquidar na tesouraria"
                                ),
                            }
                        }
                        None => break,
                    }
                }
            }
        }
    }

    pub fn parse_incoming_invoice(data: &[u8]) -> Option<InvoicePaymentEvent> {
        if let Ok(event) = serde_json::from_slice::<InvoicePaymentEvent>(data) {
            if !event.document_number.is_empty() {
                return Some(event);
            }
        }

        let val = serde_json::from_slice::<serde_json::Value>(data).ok()?;
        let payload = val.get("payload").unwrap_or(&val);

        let invoice_id = val
            .get("invoice_id")
            .or_else(|| val.get("invoiceId"))
            .or_else(|| payload.get("invoice_id"))
            .or_else(|| payload.get("invoiceId"))
            .or_else(|| payload.get("id"))
            .and_then(|v| v.as_str())
            .and_then(|s| Uuid::parse_str(s).ok())
            .unwrap_or_else(Uuid::new_v4);

        let tenant_id = val
            .get("tenant_id")
            .or_else(|| val.get("tenantId"))
            .or_else(|| payload.get("tenant_id"))
            .or_else(|| payload.get("tenantId"))
            .and_then(|v| v.as_str())
            .and_then(|s| Uuid::parse_str(s).ok())
            .unwrap_or_default();

        let document_number = payload
            .get("documentNumber")
            .or_else(|| payload.get("document_number"))
            .and_then(|v| v.as_str())?
            .to_string();

        let document_type = payload
            .get("documentType")
            .or_else(|| payload.get("document_type"))
            .and_then(|v| v.as_str())
            .unwrap_or("FT")
            .to_string();

        let payment_mechanism = payload
            .get("paymentMechanism")
            .or_else(|| payload.get("payment_mechanism"))
            .or_else(|| payload.get("paymentMethods"))
            .or_else(|| payload.get("payment_methods"))
            .and_then(|v| {
                if let Some(s) = v.as_str() {
                    Some(s.to_string())
                } else if let Some(arr) = v.as_array() {
                    arr.first()
                        .and_then(|item| item.as_str().map(|s| s.to_string()))
                } else {
                    None
                }
            });

        let gross_total = payload
            .get("amountDue")
            .or_else(|| payload.get("amount_due"))
            .or_else(|| payload.get("grossTotal"))
            .or_else(|| payload.get("gross_total"))
            .and_then(|v| {
                if let Some(s) = v.as_str() {
                    rust_decimal::Decimal::from_str_exact(s).ok()
                } else if let Some(n) = v.as_f64() {
                    rust_decimal::Decimal::try_from(n).ok()
                } else {
                    None
                }
            })
            .unwrap_or(rust_decimal::Decimal::ZERO);

        Some(InvoicePaymentEvent {
            invoice_id,
            tenant_id,
            document_number,
            document_type,
            payment_mechanism,
            gross_total,
        })
    }

    pub fn parse_incoming_payment(data: &[u8]) -> Option<InvoiceReceivedPaymentEvent> {
        let value: serde_json::Value = serde_json::from_slice(data).ok()?;
        let event_type = value.get("event_type")?.as_str()?;
        if !event_type.starts_with("fiscal.payment.received.") {
            return None;
        }
        let payload = value.get("payload")?;
        let parse_uuid = |value: Option<&serde_json::Value>| {
            value
                .and_then(serde_json::Value::as_str)
                .and_then(|value| Uuid::parse_str(value).ok())
        };
        let parse_amount = |value: Option<&serde_json::Value>| {
            value.and_then(|value| {
                if let Some(text) = value.as_str() {
                    rust_decimal::Decimal::from_str_exact(text).ok()
                } else {
                    value
                        .as_f64()
                        .and_then(|number| rust_decimal::Decimal::try_from(number).ok())
                }
            })
        };
        Some(InvoiceReceivedPaymentEvent {
            tenant_id: parse_uuid(value.get("tenant_id"))?,
            invoice_id: parse_uuid(value.get("invoice_id"))?,
            payment_id: parse_uuid(
                payload
                    .get("paymentId")
                    .or_else(|| payload.get("payment_id")),
            )?,
            amount: parse_amount(payload.get("amount"))?,
        })
    }

    pub fn parse_incoming_supplier_invoice(data: &[u8]) -> Option<SupplierInvoicePostedEvent> {
        let val = serde_json::from_slice::<serde_json::Value>(data).ok()?;
        let event_type = val.get("event_type").and_then(|v| v.as_str())?;
        if event_type != "inventory.supplier_invoice_posted" {
            return None;
        }
        let tenant_id = val
            .get("tenant_id")
            .and_then(|v| v.as_str())
            .and_then(|s| Uuid::parse_str(s).ok())?;
        let payload = val.get("payload")?;

        let parse_dec = |v: Option<&serde_json::Value>| -> rust_decimal::Decimal {
            match v {
                Some(serde_json::Value::String(s)) => {
                    rust_decimal::Decimal::from_str_exact(s).unwrap_or_default()
                }
                Some(serde_json::Value::Number(n)) => n
                    .as_f64()
                    .and_then(|f| rust_decimal::Decimal::try_from(f).ok())
                    .unwrap_or_default(),
                _ => rust_decimal::Decimal::ZERO,
            }
        };
        let parse_date = |v: Option<&serde_json::Value>| -> chrono::NaiveDate {
            v.and_then(|x| x.as_str())
                .and_then(|s| chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
                .unwrap_or_else(|| chrono::Utc::now().date_naive())
        };

        let internal_number = payload
            .get("internalNumber")
            .and_then(|v| v.as_str())?
            .to_string();
        let supplier_invoice_number = payload
            .get("supplierInvoiceNumber")
            .and_then(|v| v.as_str())?
            .to_string();
        let supplier_name = payload
            .get("supplierName")
            .and_then(|v| v.as_str())?
            .to_string();
        let gross_total = parse_dec(payload.get("grossTotal"));
        if gross_total <= rust_decimal::Decimal::ZERO {
            return None;
        }

        Some(SupplierInvoicePostedEvent {
            tenant_id,
            internal_number,
            supplier_invoice_number,
            supplier_id: payload
                .get("supplierId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            supplier_name,
            supplier_nif: payload
                .get("supplierNif")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            currency: payload
                .get("currency")
                .and_then(|v| v.as_str())
                .unwrap_or("AOA")
                .to_string(),
            gross_total,
            withholding_rate: parse_dec(payload.get("withholdingRate")),
            withholding_amount: parse_dec(payload.get("withholdingAmount")),
            net_payable: parse_dec(payload.get("netPayable")),
            issue_date: parse_date(payload.get("issueDate")),
            due_date: parse_date(payload.get("dueDate")),
        })
    }

    async fn run_rabbitmq_listener(
        rabbitmq_url: String,
        command: Arc<RegisterInvoiceReceivableHandler>,
        payable_cmd: Arc<PayableCommands>,
        shutdown_rx: &mut watch::Receiver<bool>,
    ) {
        let exchange_name = ShortString::from("fiscal.events");
        let queue_name = ShortString::from("treasury.invoice_issued");
        let routing_key = ShortString::from("fiscal.event.#");

        loop {
            if *shutdown_rx.borrow() {
                break;
            }

            match Connection::connect(&rabbitmq_url, ConnectionProperties::default()).await {
                Ok(conn) => {
                    tracing::info!("Ligação AMQP de tesouraria estabelecida");
                    if let Ok(channel) = conn.create_channel().await {
                        if let Err(err) = channel
                            .basic_qos(20, lapin::options::BasicQosOptions::default())
                            .await
                        {
                            tracing::warn!(error = %err, "Falha ao configurar QoS AMQP na tesouraria");
                            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                            continue;
                        }

                        if let Err(err) = channel
                            .exchange_declare(
                                exchange_name.clone(),
                                ExchangeKind::Topic,
                                ExchangeDeclareOptions {
                                    durable: true,
                                    ..Default::default()
                                },
                                FieldTable::default(),
                            )
                            .await
                        {
                            tracing::warn!(error = %err, "Falha ao declarar exchange 'fiscal.events'");
                            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                            continue;
                        }

                        Self::declare_dlq(&channel).await;

                        if let Err(err) = channel
                            .queue_declare(
                                queue_name.clone(),
                                QueueDeclareOptions {
                                    durable: true,
                                    ..Default::default()
                                },
                                FieldTable::default(),
                            )
                            .await
                        {
                            tracing::warn!(error = %err, "Falha ao declarar fila '{}'", queue_name);
                            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                            continue;
                        }

                        if let Err(err) = channel
                            .queue_bind(
                                queue_name.clone(),
                                exchange_name.clone(),
                                routing_key.clone(),
                                QueueBindOptions::default(),
                                FieldTable::default(),
                            )
                            .await
                        {
                            tracing::warn!(error = %err, "Falha ao associar fila '{}' a '{}'", queue_name, routing_key);
                            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                            continue;
                        }

                        if let Err(err) = channel
                            .queue_bind(
                                queue_name.clone(),
                                exchange_name.clone(),
                                ShortString::from("inventory.event.supplier_invoice_posted"),
                                QueueBindOptions::default(),
                                FieldTable::default(),
                            )
                            .await
                        {
                            tracing::warn!(error = %err, "Falha ao associar fila '{}' a faturas de fornecedor", queue_name);
                            tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                            continue;
                        }

                        let mut consumer = match channel
                            .basic_consume(
                                queue_name.clone(),
                                ShortString::from("kudiba_treasury_consumer"),
                                BasicConsumeOptions::default(),
                                FieldTable::default(),
                            )
                            .await
                        {
                            Ok(c) => c,
                            Err(e) => {
                                tracing::warn!("Erro ao criar subscrição AMQP: {}", e);
                                tokio::time::sleep(std::time::Duration::from_secs(5)).await;
                                continue;
                            }
                        };

                        loop {
                            tokio::select! {
                                Ok(()) = shutdown_rx.changed() => {
                                    if *shutdown_rx.borrow() {
                                        break;
                                    }
                                }
                                delivery_opt = consumer.next() => {
                                    match delivery_opt {
                                        Some(Ok(delivery)) => {
                                            let routing = delivery.routing_key.to_string();
                                            if let Some(event) = Self::parse_incoming_supplier_invoice(&delivery.data) {
                                                let result = crate::config::with_tenant_context(
                                                    Some(event.tenant_id),
                                                    payable_cmd.create_payable_from_event(
                                                        event.tenant_id,
                                                        &event.internal_number,
                                                        event.supplier_id.clone(),
                                                        &event.supplier_name,
                                                        event.supplier_nif.clone(),
                                                        &event.supplier_invoice_number,
                                                        &event.currency,
                                                        event.gross_total,
                                                        event.withholding_rate,
                                                        event.withholding_amount,
                                                        event.net_payable,
                                                        event.issue_date,
                                                        event.due_date,
                                                    ),
                                                )
                                                .await;
                                                match result {
                                                    Ok(()) => {
                                                        tracing::info!(
                                                            internal_number = %event.internal_number,
                                                            supplier = %event.supplier_name,
                                                            "Fatura de fornecedor registada automaticamente em Contas a Pagar"
                                                        );
                                                        let _ = delivery.ack(BasicAckOptions::default()).await;
                                                    }
                                                    Err(err) => {
                                                        tracing::warn!(error = %err, "Falha ao registar conta a pagar de compras; encaminhando para DLQ");
                                                        Self::handle_failure(&channel, &delivery, &routing, &err.to_string()).await;
                                                    }
                                                }
                                                continue;
                                            }
                                            if let Some(event) = Self::parse_incoming_payment(&delivery.data) {
                                                let result = crate::config::with_tenant_context(
                                                    Some(event.tenant_id),
                                                    command.apply_payment(
                                                        event.tenant_id,
                                                        &event.invoice_id.to_string(),
                                                        event.payment_id,
                                                        event.amount,
                                                    ),
                                                ).await;
                                                match result {
                                                    Ok(()) => {
                                                        tracing::info!(
                                                            invoice_id = %event.invoice_id,
                                                            payment_id = %event.payment_id,
                                                            amount = %event.amount,
                                                            "Pagamento de cliente reconciliado na tesouraria"
                                                        );
                                                        if let Err(err) = delivery.ack(BasicAckOptions::default()).await {
                                                            tracing::warn!(error = %err, "Falha ao confirmar (ack) mensagem de pagamento");
                                                        }
                                                    }
                                                    Err(err) => {
                                                        tracing::warn!(
                                                            invoice_id = %event.invoice_id,
                                                            payment_id = %event.payment_id,
                                                            error = %err,
                                                            "Falha ao reconciliar pagamento; encaminhando para DLQ"
                                                        );
                                                        Self::handle_failure(&channel, &delivery, &routing, &err.to_string()).await;
                                                    }
                                                }
                                                continue;
                                            }
                                            match Self::parse_incoming_invoice(&delivery.data) {
                                                Some(event) => {
                                                    let result = crate::config::with_tenant_context(
                                                        Some(event.tenant_id),
                                                        Self::register_invoice_receivable(&command, &event),
                                                    )
                                                    .await;
                                                    match result {
                                                        Ok(()) => {
                                                            tracing::info!(
                                                                document = %event.document_number,
                                                                total = %event.gross_total,
                                                                "Fatura registada como crédito por liquidar na tesouraria"
                                                            );
                                                            if let Err(err) = delivery.ack(BasicAckOptions::default()).await {
                                                                tracing::warn!(error = %err, "Falha ao confirmar (ack) mensagem AMQP");
                                                            }
                                                        }
                                                        Err(err) => {
                                                            tracing::warn!(
                                                                document = %event.document_number,
                                                                error = %err,
                                                                "Falha ao registar crédito por liquidar; encaminhando para DLQ"
                                                            );
                                                            Self::handle_failure(&channel, &delivery, &routing, &err.to_string()).await;
                                                        }
                                                    }
                                                }
                                                None => {
                                                    tracing::warn!("Mensagem AMQP inválida; encaminhando para DLQ");
                                                    Self::handle_failure(&channel, &delivery, &routing, "payload de evento inválido").await;
                                                }
                                            }
                                        }
                                        Some(Err(err)) => {
                                            tracing::warn!("Erro no stream AMQP: {}", err);
                                            break;
                                        }
                                        None => break,
                                    }
                                }
                            }
                        }
                    }
                }
                Err(err) => {
                    tracing::debug!("Aguardando broker RabbitMQ ({})...", err);
                    tokio::select! {
                        Ok(()) = shutdown_rx.changed() => {
                            if *shutdown_rx.borrow() { break; }
                        }
                        _ = tokio::time::sleep(std::time::Duration::from_secs(5)) => {}
                    }
                }
            }
        }
    }

    async fn register_invoice_receivable(
        command: &RegisterInvoiceReceivableHandler,
        event: &InvoicePaymentEvent,
    ) -> Result<(), DomainError> {
        command
            .execute(
                event.tenant_id,
                event.invoice_id.to_string(),
                event.document_number.clone(),
                event.document_type.clone(),
                event.payment_mechanism.clone(),
                event.gross_total,
            )
            .await
            .map(|_| ())
    }

    async fn handle_failure(
        channel: &lapin::Channel,
        delivery: &lapin::message::Delivery,
        routing_key: &str,
        error: &str,
    ) {
        match Self::publish_to_dlq(channel, &delivery.data, routing_key, error).await {
            Ok(()) => {
                if let Err(err) = delivery.ack(BasicAckOptions::default()).await {
                    tracing::warn!(error = %err, "Falha ao confirmar mensagem encaminhada para DLQ");
                }
            }
            Err(err) => {
                tracing::error!(error = %err, "Falha ao publicar na DLQ; mensagem será reenfileirada");
                let _ = delivery
                    .nack(BasicNackOptions {
                        requeue: true,
                        multiple: false,
                    })
                    .await;
            }
        }
    }

    async fn declare_dlq(channel: &lapin::Channel) {
        if let Err(err) = channel
            .exchange_declare(
                ShortString::from("fiscal.events.dlx"),
                ExchangeKind::Topic,
                ExchangeDeclareOptions {
                    durable: true,
                    ..Default::default()
                },
                FieldTable::default(),
            )
            .await
        {
            tracing::warn!(error = %err, "Falha ao declarar exchange de dead-letter 'fiscal.events.dlx'");
            return;
        }

        if let Err(err) = channel
            .queue_declare(
                ShortString::from("fiscal.events.dlq"),
                QueueDeclareOptions {
                    durable: true,
                    ..Default::default()
                },
                FieldTable::default(),
            )
            .await
        {
            tracing::warn!(error = %err, "Falha ao declarar fila de dead-letter 'fiscal.events.dlq'");
            return;
        }

        if let Err(err) = channel
            .queue_bind(
                ShortString::from("fiscal.events.dlq"),
                ShortString::from("fiscal.events.dlx"),
                ShortString::from("#"),
                QueueBindOptions::default(),
                FieldTable::default(),
            )
            .await
        {
            tracing::warn!(error = %err, "Falha ao associar fila de dead-letter 'fiscal.events.dlq'");
        }
    }

    async fn publish_to_dlq(
        channel: &lapin::Channel,
        data: &[u8],
        routing_key: &str,
        error: &str,
    ) -> Result<(), lapin::Error> {
        let mut headers = FieldTable::default();
        headers.insert(
            ShortString::from("x-error"),
            AMQPValue::LongString(error.to_string().into()),
        );
        headers.insert(
            ShortString::from("x-original-routing-key"),
            AMQPValue::LongString(routing_key.to_string().into()),
        );
        headers.insert(
            ShortString::from("x-original-queue"),
            AMQPValue::LongString("treasury.invoice_issued".into()),
        );

        headers.insert(
            ShortString::from("x-compensation-hint"),
            AMQPValue::LongString(
                "Documento fiscal certificado: emitir Nota de Crédito (NC) ou ajuste de inventário assistido; não apagar a fatura."
                    .into(),
            ),
        );

        let properties = BasicProperties::default()
            .with_content_type(ShortString::from("application/json"))
            .with_delivery_mode(2)
            .with_headers(headers);

        channel
            .basic_publish(
                ShortString::from("fiscal.events.dlx"),
                ShortString::from("fiscal.event.failed"),
                BasicPublishOptions::default(),
                data,
                properties,
            )
            .await?
            .await?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_payment_event_with_decimal_string_amount() {
        let tenant_id = Uuid::new_v4();
        let invoice_id = Uuid::new_v4();
        let payment_id = Uuid::new_v4();
        let event = serde_json::json!({
            "tenant_id": tenant_id,
            "invoice_id": invoice_id,
            "event_type": format!("fiscal.payment.received.{payment_id}"),
            "payload": {
                "paymentId": payment_id,
                "amount": "1250.50"
            }
        });

        let parsed = TreasuryEventConsumer::parse_incoming_payment(
            serde_json::to_string(&event).unwrap().as_bytes(),
        )
        .unwrap();

        assert_eq!(parsed.tenant_id, tenant_id);
        assert_eq!(parsed.invoice_id, invoice_id);
        assert_eq!(parsed.payment_id, payment_id);
        assert_eq!(
            parsed.amount,
            rust_decimal::Decimal::from_str_exact("1250.50").unwrap()
        );
    }

    #[test]
    fn prefers_amount_due_when_parsing_invoice_event() {
        let event = serde_json::json!({
            "tenant_id": Uuid::new_v4(),
            "invoice_id": Uuid::new_v4(),
            "event_type": "fiscal.invoice.issued",
            "payload": {
                "documentNumber": "FT 2025/1",
                "documentType": "FT",
                "grossTotal": "1000.00",
                "amountDue": "1080.00"
            }
        });

        let parsed = TreasuryEventConsumer::parse_incoming_invoice(
            serde_json::to_string(&event).unwrap().as_bytes(),
        )
        .unwrap();

        assert_eq!(
            parsed.gross_total,
            rust_decimal::Decimal::from_str_exact("1080.00").unwrap()
        );
    }

    #[test]
    fn parses_supplier_invoice_posted_event() {
        let tenant_id = Uuid::new_v4();
        let supplier_id = Uuid::new_v4();
        let event = serde_json::json!({
            "event_id": Uuid::new_v4(),
            "tenant_id": tenant_id,
            "event_type": "inventory.supplier_invoice_posted",
            "payload": {
                "internalNumber": "VF-2026-0001",
                "supplierInvoiceNumber": "FT-FORN-99",
                "supplierId": supplier_id.to_string(),
                "supplierName": "Distribuidora Luanda Lda",
                "supplierNif": "5401234567",
                "currency": "AOA",
                "grossTotal": "114000.00",
                "withholdingRate": "6.50",
                "withholdingAmount": "6500.00",
                "netPayable": "107500.00",
                "issueDate": "2026-04-01",
                "dueDate": "2026-05-01"
            }
        });

        let parsed = TreasuryEventConsumer::parse_incoming_supplier_invoice(
            serde_json::to_string(&event).unwrap().as_bytes(),
        )
        .unwrap();

        assert_eq!(parsed.tenant_id, tenant_id);
        assert_eq!(parsed.internal_number, "VF-2026-0001");
        assert_eq!(parsed.supplier_invoice_number, "FT-FORN-99");
        assert_eq!(parsed.supplier_id, Some(supplier_id.to_string()));
        assert_eq!(parsed.supplier_name, "Distribuidora Luanda Lda");
        assert_eq!(
            parsed.gross_total,
            rust_decimal::Decimal::from_str_exact("114000.00").unwrap()
        );
        assert_eq!(
            parsed.withholding_amount,
            rust_decimal::Decimal::from_str_exact("6500.00").unwrap()
        );
        assert_eq!(
            parsed.net_payable,
            rust_decimal::Decimal::from_str_exact("107500.00").unwrap()
        );
    }
}
