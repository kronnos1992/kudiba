use chrono::NaiveDate;
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::domain::entities::{Account, Journal, JournalEntry};

fn xml_escape(input: &str) -> String {
    let mut escaped = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&apos;"),
            c if c.is_control() && c != '\n' && c != '\r' && c != '\t' => {}
            c => escaped.push(c),
        }
    }
    escaped
}

pub struct SaftAccountingGenerator;

impl SaftAccountingGenerator {
    pub fn generate_xml(
        tenant_id: Uuid,
        company_name: &str,
        tax_registration_number: &str,
        fiscal_year: i32,
        start_date: NaiveDate,
        end_date: NaiveDate,
        accounts: &[Account],
        journals: &[Journal],
        entries: &[JournalEntry],
    ) -> String {
        let mut total_debit = Decimal::ZERO;
        let mut total_credit = Decimal::ZERO;

        for entry in entries {
            total_debit += entry.total_debit;
            total_credit += entry.total_credit;
        }

        let mut xml = String::with_capacity(16 * 1024);
        xml.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n");
        xml.push_str("<AuditFile xmlns=\"urn:OECD:StandardAuditFile-Tax:AO_1.01_01\">\n");

        // Header
        xml.push_str("  <Header>\n");
        xml.push_str("    <AuditFileVersion>1.01_01</AuditFileVersion>\n");
        xml.push_str(&format!("    <CompanyID>{}</CompanyID>\n", tenant_id));
        xml.push_str(&format!(
            "    <TaxRegistrationNumber>{}</TaxRegistrationNumber>\n",
            xml_escape(tax_registration_number)
        ));
        xml.push_str("    <TaxAccountingBasis>C</TaxAccountingBasis>\n");
        xml.push_str(&format!(
            "    <CompanyName>{}</CompanyName>\n",
            xml_escape(company_name)
        ));
        xml.push_str(&format!("    <FiscalYear>{}</FiscalYear>\n", fiscal_year));
        xml.push_str(&format!("    <StartDate>{}</StartDate>\n", start_date));
        xml.push_str(&format!("    <EndDate>{}</EndDate>\n", end_date));
        xml.push_str("    <CurrencyCode>AOA</CurrencyCode>\n");
        xml.push_str("  </Header>\n");

        // MasterFiles - GeneralLedgerAccounts
        let trial_balance =
            crate::domain::services::TrialBalanceCalculator::calculate(accounts, entries);
        let balance_map: std::collections::HashMap<
            String,
            &crate::domain::services::TrialBalanceRow,
        > = trial_balance
            .rows
            .iter()
            .map(|r| (r.account_code.clone(), r))
            .collect();

        xml.push_str("  <MasterFiles>\n");
        xml.push_str("    <GeneralLedgerAccounts>\n");
        for acc in accounts {
            let (op_deb, op_cred, cl_deb, cl_cred) = match balance_map.get(&acc.account_code) {
                Some(row) => (
                    row.opening_debit,
                    row.opening_credit,
                    row.closing_debit,
                    row.closing_credit,
                ),
                None => (Decimal::ZERO, Decimal::ZERO, Decimal::ZERO, Decimal::ZERO),
            };

            xml.push_str("      <Account>\n");
            xml.push_str(&format!(
                "        <AccountID>{}</AccountID>\n",
                xml_escape(&acc.account_code)
            ));
            xml.push_str(&format!(
                "        <AccountDescription>{}</AccountDescription>\n",
                xml_escape(&acc.account_name)
            ));
            xml.push_str(&format!(
                "        <OpeningDebitBalance>{:.2}</OpeningDebitBalance>\n",
                op_deb
            ));
            xml.push_str(&format!(
                "        <OpeningCreditBalance>{:.2}</OpeningCreditBalance>\n",
                op_cred
            ));
            xml.push_str(&format!(
                "        <ClosingDebitBalance>{:.2}</ClosingDebitBalance>\n",
                cl_deb
            ));
            xml.push_str(&format!(
                "        <ClosingCreditBalance>{:.2}</ClosingCreditBalance>\n",
                cl_cred
            ));
            xml.push_str(&format!(
                "        <GroupingCategory>{}</GroupingCategory>\n",
                if acc.is_analytical { "AR" } else { "GR" }
            ));
            if let Some(ref grp) = acc.saft_grouping_code {
                xml.push_str(&format!(
                    "        <GroupingCode>{}</GroupingCode>\n",
                    xml_escape(grp)
                ));
            }
            xml.push_str("      </Account>\n");
        }
        xml.push_str("    </GeneralLedgerAccounts>\n");
        xml.push_str("  </MasterFiles>\n");

        // GeneralLedgerEntries
        xml.push_str("  <GeneralLedgerEntries>\n");
        xml.push_str(&format!(
            "    <NumberOfEntries>{}</NumberOfEntries>\n",
            entries.len()
        ));
        xml.push_str(&format!(
            "    <TotalDebit>{:.2}</TotalDebit>\n",
            total_debit
        ));
        xml.push_str(&format!(
            "    <TotalCredit>{:.2}</TotalCredit>\n",
            total_credit
        ));

        // Agrupamento por Diário
        for journal in journals {
            let j_entries: Vec<&JournalEntry> = entries
                .iter()
                .filter(|e| e.journal_id == journal.id)
                .collect();
            if j_entries.is_empty() {
                continue;
            }

            xml.push_str("    <Journal>\n");
            xml.push_str(&format!(
                "      <JournalID>{}</JournalID>\n",
                xml_escape(&journal.code)
            ));
            xml.push_str(&format!(
                "      <Description>{}</Description>\n",
                xml_escape(&journal.name)
            ));

            for entry in j_entries {
                xml.push_str("      <Transaction>\n");
                xml.push_str(&format!(
                    "        <TransactionID>{} {}</TransactionID>\n",
                    xml_escape(&journal.code),
                    entry.entry_number
                ));
                xml.push_str(&format!("        <Period>{}</Period>\n", entry.period));
                xml.push_str(&format!(
                    "        <TransactionDate>{}</TransactionDate>\n",
                    entry.transaction_date
                ));
                xml.push_str(&format!(
                    "        <SourceID>{}</SourceID>\n",
                    xml_escape(entry.source_service.as_deref().unwrap_or("manual"))
                ));
                xml.push_str(&format!(
                    "        <Description>{}</Description>\n",
                    xml_escape(&entry.description)
                ));

                for line in &entry.lines {
                    xml.push_str("        <Line>\n");
                    xml.push_str(&format!(
                        "          <RecordID>{}</RecordID>\n",
                        line.line_number
                    ));
                    xml.push_str(&format!(
                        "          <AccountID>{}</AccountID>\n",
                        xml_escape(&line.account_code)
                    ));
                    if let Some(ref desc) = line.description {
                        xml.push_str(&format!(
                            "          <Description>{}</Description>\n",
                            xml_escape(desc)
                        ));
                    }
                    if line.debit_amount > Decimal::ZERO {
                        xml.push_str(&format!(
                            "          <DebitAmount>{:.2}</DebitAmount>\n",
                            line.debit_amount
                        ));
                    }
                    if line.credit_amount > Decimal::ZERO {
                        xml.push_str(&format!(
                            "          <CreditAmount>{:.2}</CreditAmount>\n",
                            line.credit_amount
                        ));
                    }
                    xml.push_str("        </Line>\n");
                }

                xml.push_str("      </Transaction>\n");
            }

            xml.push_str("    </Journal>\n");
        }

        xml.push_str("  </GeneralLedgerEntries>\n");
        xml.push_str("</AuditFile>\n");

        xml
    }
}
