use std::sync::Arc;

use async_trait::async_trait;
use base64::{
    engine::general_purpose::{STANDARD as BASE64, URL_SAFE_NO_PAD as BASE64URL},
    Engine as _,
};
use rsa::{
    pkcs1::DecodeRsaPrivateKey,
    pkcs1v15::{Pkcs1v15Sign, Signature, VerifyingKey},
    pkcs8::{DecodePrivateKey, EncodePrivateKey, EncodePublicKey, LineEnding},
    signature::Verifier,
    traits::PublicKeyParts,
    RsaPrivateKey, RsaPublicKey,
};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::config::Config;
use crate::domain::error::DomainError;
use crate::domain::ports::crypto_signer::{CryptoSigner, SignedDocument};
use crate::domain::value_objects::canonical_buffer::CanonicalBuffer;
use crate::domain::value_objects::validation_code::extract_from_base64_signature;

/// Tamanho obrigatório da chave RSA definido pelo Decreto Presidencial n.º 71/25
const RSA_KEY_BITS: usize = 2048;

/// Par de chaves RSA gerado para submissão e credenciação junto da AGT
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgtGeneratedKeypair {
    pub private_key_pem: String,
    pub public_key_pem: String,
    pub key_size_bits: usize,
}

/// Assinador RSA-2048 / SHA-256 PKCS#1 v1.5 do motor fiscal.
///
/// Carrega a chave privada a partir de `AGT_RSA_PRIVATE_KEY_PATH` ou
/// `AGT_RSA_PRIVATE_KEY_PEM` (PKCS#8 ou PKCS#1).
/// Em ambiente de PRODUÇÃO, a presença da chave certificada pela AGT é obrigatória.
/// Em desenvolvimento, uma chave efémera de 2048 bits é gerada com aviso explícito.
pub struct RsaCryptoSigner {
    private_key: Arc<RsaPrivateKey>,
    public_key_pem: String,
    key_version: String,
}

impl RsaCryptoSigner {
    /// Carrega o assinador validando requisitos de segurança de acordo com o ambiente
    pub fn from_config(config: &Config) -> Result<Self, DomainError> {
        let pem_from_file = if let Some(ref path) = config.agt_private_key_path {
            match std::fs::read_to_string(path) {
                Ok(content) if !content.trim().is_empty() => Some(content),
                Ok(_) => {
                    return Err(DomainError::Crypto(format!(
                        "Ficheiro de chave privada RSA '{}' está vazio.",
                        path
                    )));
                }
                Err(err) => {
                    return Err(DomainError::Crypto(format!(
                        "Falha ao ler chave privada RSA do ficheiro '{}': {}",
                        path, err
                    )));
                }
            }
        } else {
            None
        };

        let raw_pem = pem_from_file
            .as_deref()
            .or(config.agt_private_key_pem.as_deref());

        match raw_pem {
            Some(pem) => Self::from_private_key_pem(pem.trim(), &config.agt_key_version),
            None => {
                if config.is_production() {
                    Err(DomainError::Crypto(
                        "ERRO CRÍTICO DE CONFORMIDADE FISCAL (Decreto Presidencial n.º 71/25): \
                         Ambiente de PRODUÇÃO proíbe o uso de chaves efémeras. \
                         Configure a chave privada RSA-2048 certificada pela Administração Tributária através de \
                         AGT_RSA_PRIVATE_KEY_PEM ou AGT_RSA_PRIVATE_KEY_PATH."
                            .to_string(),
                    ))
                } else {
                    tracing::warn!(
                        "AGT_RSA_PRIVATE_KEY_PEM / AGT_RSA_PRIVATE_KEY_PATH não configuradas: \
                         a gerar chave RSA-2048 efémera (aceite estritamente em desenvolvimento/testes)"
                    );
                    Self::from_private_key(&generate_ephemeral_key()?, &config.agt_key_version)
                }
            }
        }
    }

    pub fn from_optional_software_config(config: &Config) -> Result<Option<Self>, DomainError> {
        let pem_from_file = if let Some(ref path) = config.agt_software_private_key_path {
            match std::fs::read_to_string(path) {
                Ok(content) if !content.trim().is_empty() => Some(content),
                Ok(_) => {
                    return Err(DomainError::Crypto(format!(
                        "Ficheiro de chave privada RSA do software '{}' está vazio.",
                        path
                    )));
                }
                Err(err) => {
                    return Err(DomainError::Crypto(format!(
                        "Falha ao ler chave privada RSA do software '{}': {}",
                        path, err
                    )));
                }
            }
        } else {
            None
        };

        let raw_pem = pem_from_file
            .as_deref()
            .or(config.agt_software_private_key_pem.as_deref());

        match raw_pem {
            Some(pem) => Ok(Some(Self::from_private_key_pem(
                pem.trim(),
                &config.agt_key_version,
            )?)),
            None => Ok(None),
        }
    }

    /// Carrega o assinador a partir das variáveis de ambiente (compatibilidade)
    #[allow(dead_code)]
    pub fn from_env(key_version: &str) -> Result<Self, DomainError> {
        let mut config = Config::from_env();
        config.agt_key_version = key_version.to_string();
        Self::from_config(&config)
    }

    /// Constrói o assinador a partir de uma chave privada PEM explícita
    pub fn from_private_key_pem(pem: &str, key_version: &str) -> Result<Self, DomainError> {
        Self::from_private_key(&load_private_key(pem)?, key_version)
    }

    /// Constrói o assinador a partir de uma chave privada já carregada
    pub fn from_private_key(
        private_key: &RsaPrivateKey,
        key_version: &str,
    ) -> Result<Self, DomainError> {
        let public_key = RsaPublicKey::from(private_key);
        let public_key_pem = public_key
            .to_public_key_pem(LineEnding::LF)
            .map_err(|err| {
                DomainError::Crypto(format!("Falha ao exportar chave pública PEM: {}", err))
            })?;

        Ok(Self {
            private_key: Arc::new(private_key.clone()),
            public_key_pem,
            key_version: key_version.to_string(),
        })
    }

    /// Assina o buffer canónico e devolve o bloco de assinatura fiscal
    pub fn sign_buffer(
        &self,
        canonical_buffer: &CanonicalBuffer,
    ) -> Result<SignedDocument, DomainError> {
        let buffer = Zeroizing::new(canonical_buffer.as_str().as_bytes().to_vec());
        let digest = Zeroizing::new(Sha256::digest(buffer.as_slice()).to_vec());
        let hash_hex = to_lowercase_hex(&digest);

        let signature = self
            .private_key
            .sign(Pkcs1v15Sign::new::<Sha256>(), &digest)
            .map_err(|err| {
                DomainError::Crypto(format!("Falha ao assinar buffer canónico: {}", err))
            })?;

        let signature_bytes: &[u8] = signature.as_ref();
        let signature_base64 = BASE64.encode(signature_bytes);
        let validation_chars = extract_from_base64_signature(&signature_base64)?;

        Ok(SignedDocument {
            signature_base64,
            hash_sha256: hash_hex,
            validation_chars,
            signed_at: chrono::Utc::now(),
        })
    }

    /// Verifica uma assinatura Base64 contra o buffer canónico reconstruído
    pub fn verify_buffer(
        &self,
        canonical_buffer: &CanonicalBuffer,
        signature_base64: &str,
    ) -> bool {
        let Ok(signature_bytes) = BASE64.decode(signature_base64.trim()) else {
            return false;
        };

        let signature = match Signature::try_from(signature_bytes.as_slice()) {
            Ok(signature) => signature,
            Err(_) => return false,
        };

        let verifying_key = VerifyingKey::<Sha256>::new(self.public_key());
        verifying_key
            .verify(canonical_buffer.as_str().as_bytes(), &signature)
            .is_ok()
    }

    pub fn sign_jws_rs256(&self, payload: &serde_json::Value) -> Result<String, DomainError> {
        let header_json = r#"{"typ":"JOSE","alg":"RS256"}"#;
        let payload_bytes = serde_json::to_vec(payload).map_err(|err| {
            DomainError::Crypto(format!("Falha ao serializar payload JWS: {err}"))
        })?;

        let header_b64 = BASE64URL.encode(header_json.as_bytes());
        let payload_b64 = BASE64URL.encode(&payload_bytes);
        let signing_input = format!("{header_b64}.{payload_b64}");

        let digest = Zeroizing::new(Sha256::digest(signing_input.as_bytes()).to_vec());
        let signature = self
            .private_key
            .sign(Pkcs1v15Sign::new::<Sha256>(), &digest)
            .map_err(|err| DomainError::Crypto(format!("Falha ao assinar JWS RS256: {err}")))?;

        let sig_b64 = BASE64URL.encode(signature.as_slice());
        Ok(format!("{signing_input}.{sig_b64}"))
    }

    #[allow(dead_code)]
    pub fn verify_jws_rs256(&self, token: &str) -> Result<serde_json::Value, DomainError> {
        let mut parts = token.split('.');
        let (Some(header_b64), Some(payload_b64), Some(sig_b64), None) =
            (parts.next(), parts.next(), parts.next(), parts.next())
        else {
            return Err(DomainError::Crypto(
                "Token JWS compacto inválido: esperadas 3 partes.".to_string(),
            ));
        };

        let header_bytes = BASE64URL
            .decode(header_b64)
            .map_err(|_| DomainError::Crypto("Cabeçalho JWS Base64URL inválido.".to_string()))?;
        let header: serde_json::Value = serde_json::from_slice(&header_bytes)
            .map_err(|_| DomainError::Crypto("Cabeçalho JWS JSON inválido.".to_string()))?;
        if header.get("alg").and_then(|v| v.as_str()) != Some("RS256") {
            return Err(DomainError::Crypto(
                "Algoritmo JWS inválido: esperado RS256.".to_string(),
            ));
        }

        let sig_bytes = BASE64URL
            .decode(sig_b64)
            .map_err(|_| DomainError::Crypto("Assinatura JWS Base64URL inválida.".to_string()))?;
        let signature = Signature::try_from(sig_bytes.as_slice())
            .map_err(|_| DomainError::Crypto("Assinatura RSA JWS malformada.".to_string()))?;

        let signing_input = format!("{header_b64}.{payload_b64}");
        let verifying_key = VerifyingKey::<Sha256>::new(self.public_key());
        verifying_key
            .verify(signing_input.as_bytes(), &signature)
            .map_err(|_| {
                DomainError::Crypto("Verificação da assinatura JWS RS256 falhou.".to_string())
            })?;

        let payload_bytes = BASE64URL
            .decode(payload_b64)
            .map_err(|_| DomainError::Crypto("Payload JWS Base64URL inválido.".to_string()))?;
        serde_json::from_slice(&payload_bytes)
            .map_err(|_| DomainError::Crypto("Payload JWS JSON inválido.".to_string()))
    }

    fn public_key(&self) -> RsaPublicKey {
        RsaPublicKey::from(self.private_key.as_ref())
    }
}

#[async_trait]
impl CryptoSigner for RsaCryptoSigner {
    async fn sign_canonical_buffer(
        &self,
        canonical_buffer: &CanonicalBuffer,
    ) -> Result<SignedDocument, DomainError> {
        self.sign_buffer(canonical_buffer)
    }

    async fn verify_signature(
        &self,
        canonical_buffer: &CanonicalBuffer,
        signature_base64: &str,
    ) -> bool {
        self.verify_buffer(canonical_buffer, signature_base64)
    }

    fn sign_jws_rs256(&self, payload: &serde_json::Value) -> Result<String, DomainError> {
        RsaCryptoSigner::sign_jws_rs256(self, payload)
    }

    fn public_key_pem(&self) -> String {
        self.public_key_pem.clone()
    }

    fn key_version(&self) -> String {
        self.key_version.clone()
    }
}

/// Gera um par oficial de chaves RSA-2048 para credenciação e certificação junto da AGT
pub fn generate_agt_keypair() -> Result<AgtGeneratedKeypair, DomainError> {
    let mut rng = rand_core::OsRng;
    let private_key = RsaPrivateKey::new(&mut rng, RSA_KEY_BITS)
        .map_err(|err| DomainError::Crypto(format!("Falha ao gerar chave RSA-2048: {}", err)))?;

    let private_key_pem = private_key
        .to_pkcs8_pem(LineEnding::LF)
        .map_err(|err| {
            DomainError::Crypto(format!("Falha ao exportar chave privada PKCS#8: {}", err))
        })?
        .to_string();

    let public_key = RsaPublicKey::from(&private_key);
    let public_key_pem = public_key
        .to_public_key_pem(LineEnding::LF)
        .map_err(|err| {
            DomainError::Crypto(format!("Falha ao exportar chave pública X.509: {}", err))
        })?;

    Ok(AgtGeneratedKeypair {
        private_key_pem,
        public_key_pem,
        key_size_bits: RSA_KEY_BITS,
    })
}

pub struct NormalizedTenantPrivateKey {
    pub private_key_pem: Zeroizing<String>,
    pub public_key_pem: String,
    pub key_fingerprint_sha256: String,
}

pub fn normalize_and_validate_private_key_pem(
    raw: &str,
) -> Result<NormalizedTenantPrivateKey, DomainError> {
    let cleaned = raw
        .replace('\0', "")
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim()
        .to_string();
    if cleaned.is_empty() {
        return Err(DomainError::invalid(
            "Chave privada RSA da AGT não pode estar vazia.",
        ));
    }

    let private_key = load_private_key(&cleaned).or_else(|_| {
        let body = extract_pem_or_raw_base64(&cleaned);
        let compact: String = body.chars().filter(|c| !c.is_whitespace()).collect();
        let der = BASE64.decode(compact.as_bytes()).map_err(|_| {
            DomainError::invalid(
                "Chave privada RSA inválida: forneça PEM (PKCS#8/PKCS#1) ou Base64 DER válido.",
            )
        })?;
        RsaPrivateKey::from_pkcs8_der(&der)
            .or_else(|_| RsaPrivateKey::from_pkcs1_der(&der))
            .map_err(|_| {
                DomainError::invalid(
                    "Chave privada RSA inválida: conteúdo DER não corresponde a PKCS#8 nem PKCS#1.",
                )
            })
    })?;

    let key_bits = private_key.size() * 8;
    if key_bits < RSA_KEY_BITS {
        return Err(DomainError::invalid(format!(
            "Chave RSA rejeitada: tamanho de {key_bits} bits é inferior ao mínimo legal de {RSA_KEY_BITS} bits."
        )));
    }

    let private_key_pem = Zeroizing::new(
        private_key
            .to_pkcs8_pem(LineEnding::LF)
            .map_err(|err| {
                DomainError::Crypto(format!("Falha ao normalizar chave privada PKCS#8: {err}"))
            })?
            .to_string(),
    );

    let public_key = RsaPublicKey::from(&private_key);
    let public_key_pem = public_key
        .to_public_key_pem(LineEnding::LF)
        .map_err(|err| DomainError::Crypto(format!("Falha ao derivar chave pública PEM: {err}")))?;
    let key_fingerprint_sha256 = to_lowercase_hex(&Sha256::digest(public_key_pem.as_bytes()));

    Ok(NormalizedTenantPrivateKey {
        private_key_pem,
        public_key_pem,
        key_fingerprint_sha256,
    })
}

fn extract_pem_or_raw_base64(input: &str) -> &str {
    let after_begin = if let Some(begin_pos) = input.find("-----BEGIN") {
        let rest = &input[begin_pos + "-----BEGIN".len()..];
        if let Some(end_dashes) = rest.find("-----") {
            &rest[end_dashes + "-----".len()..]
        } else {
            input
        }
    } else {
        input
    };

    if let Some(end_pos) = after_begin.find("-----END") {
        &after_begin[..end_pos]
    } else {
        after_begin
    }
}

/// Importa a chave privada de um PEM (aceita PKCS#8 e PKCS#1)
fn load_private_key(pem: &str) -> Result<RsaPrivateKey, DomainError> {
    RsaPrivateKey::from_pkcs8_pem(pem)
        .or_else(|_| RsaPrivateKey::from_pkcs1_pem(pem))
        .map_err(|err| DomainError::Crypto(format!("AGT_RSA_PRIVATE_KEY_PEM inválida: {}", err)))
}

/// Gera a chave efémera de desenvolvimento (2048 bits)
fn generate_ephemeral_key() -> Result<RsaPrivateKey, DomainError> {
    let mut rng = rand_core::OsRng;
    RsaPrivateKey::new(&mut rng, RSA_KEY_BITS)
        .map_err(|err| DomainError::Crypto(format!("Falha ao gerar chave RSA efémera: {}", err)))
}

fn to_lowercase_hex(bytes: &[u8]) -> String {
    use std::fmt::Write;

    let mut hex = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        let _ = write!(hex, "{byte:02x}");
    }
    hex
}

#[cfg(test)]
mod tests {
    use super::*;

    fn signer() -> RsaCryptoSigner {
        let pem = generate_test_pem();
        RsaCryptoSigner::from_private_key_pem(&pem, "1").expect("chave de teste válida")
    }

    #[test]
    fn assina_e_verifica_o_buffer_canonico() {
        let signer = signer();
        let canonical = CanonicalBuffer::build(
            chrono::NaiveDate::from_ymd_opt(2026, 10, 3).unwrap(),
            chrono::Utc::now(),
            "FT KUD26/000001",
            rust_decimal::Decimal::from(855000),
            "",
        );

        let signed = signer.sign_buffer(&canonical).expect("assinatura gerada");
        assert_eq!(signed.hash_sha256.len(), 64);
        assert_eq!(signed.validation_chars.len(), 4);
        assert!(signer.verify_buffer(&canonical, &signed.signature_base64));
    }

    #[test]
    fn rejeita_assinatura_de_documento_alterado() {
        let signer = signer();
        let signed = signer
            .sign_buffer(&CanonicalBuffer::build(
                chrono::NaiveDate::from_ymd_opt(2026, 10, 3).unwrap(),
                chrono::Utc::now(),
                "FT KUD26/000001",
                rust_decimal::Decimal::from(855000),
                "",
            ))
            .unwrap();

        let tampered = CanonicalBuffer::build(
            chrono::NaiveDate::from_ymd_opt(2026, 10, 3).unwrap(),
            chrono::Utc::now(),
            "FT KUD26/000001",
            rust_decimal::Decimal::from(999999),
            "",
        );

        assert!(!signer.verify_buffer(&tampered, &signed.signature_base64));
    }

    #[test]
    fn rejeita_chave_efemera_em_producao() {
        let mut config = Config::from_env();
        config.environment = "production".to_string();
        config.agt_private_key_path = None;
        config.agt_private_key_pem = None;

        let result = RsaCryptoSigner::from_config(&config);
        assert!(
            result.is_err(),
            "produção deve rejeitar ausência de chave oficial"
        );
    }

    #[test]
    fn gera_par_de_chaves_agt_valido() {
        let keypair = generate_agt_keypair().expect("par de chaves gerado");
        assert_eq!(keypair.key_size_bits, 2048);
        assert!(keypair.private_key_pem.contains("BEGIN PRIVATE KEY"));
        assert!(keypair.public_key_pem.contains("BEGIN PUBLIC KEY"));

        let signer = RsaCryptoSigner::from_private_key_pem(&keypair.private_key_pem, "1")
            .expect("carregamento da chave gerada");
        assert_eq!(signer.key_version(), "1");
    }

    #[test]
    fn assina_e_verifica_jws_compacto_rs256() {
        let signer = signer();
        let payload = serde_json::json!({
            "productId": "Kudiba ERP",
            "productVersion": "1.0.0",
            "softwareValidationNumber": "AGT-CERT-001",
            "signatureVersion": 1
        });

        let token = signer.sign_jws_rs256(&payload).expect("jws gerado");
        let segments: Vec<&str> = token.split('.').collect();
        assert_eq!(segments.len(), 3);
        assert!(!token.contains('='));
        assert!(!token.contains('+'));
        assert!(!token.contains('/'));

        let decoded_header: serde_json::Value =
            serde_json::from_slice(&BASE64URL.decode(segments[0]).unwrap()).unwrap();
        assert_eq!(decoded_header["alg"], "RS256");
        assert_eq!(decoded_header["typ"], "JOSE");

        let verified = signer.verify_jws_rs256(&token).expect("jws verificado");
        assert_eq!(verified, payload);

        let tampered_payload = BASE64URL.encode(br#"{"productId":"Outro"}"#);
        let tampered = format!("{}.{}.{}", segments[0], tampered_payload, segments[2]);
        assert!(signer.verify_jws_rs256(&tampered).is_err());
    }

    #[test]
    fn normaliza_chave_privada_pem_e_base64_der_do_portal_agt() {
        let kp = generate_agt_keypair().expect("keypair");
        let from_pem = normalize_and_validate_private_key_pem(&kp.private_key_pem).expect("pem");
        assert_eq!(from_pem.key_fingerprint_sha256.len(), 64);

        let raw_b64: String = kp
            .private_key_pem
            .lines()
            .filter(|line| !line.starts_with("-----"))
            .collect();
        let from_b64 = normalize_and_validate_private_key_pem(&raw_b64).expect("raw base64");
        assert_eq!(
            from_pem.key_fingerprint_sha256,
            from_b64.key_fingerprint_sha256
        );
        assert_eq!(from_pem.public_key_pem, from_b64.public_key_pem);

        let single_line_pem = format!(
            "\"{}\"",
            kp.private_key_pem
                .lines()
                .collect::<Vec<_>>()
                .join(" ")
        );
        let from_single_line =
            normalize_and_validate_private_key_pem(&single_line_pem).expect("pem numa linha");
        assert_eq!(
            from_pem.key_fingerprint_sha256,
            from_single_line.key_fingerprint_sha256
        );
    }

    /// Gera um PEM PKCS#8 descartável apenas para os testes
    fn generate_test_pem() -> String {
        use rsa::pkcs8::{EncodePrivateKey, LineEnding};

        let mut rng = rand_core::OsRng;
        let key = RsaPrivateKey::new(&mut rng, RSA_KEY_BITS).unwrap();
        key.to_pkcs8_pem(LineEnding::LF).unwrap().to_string()
    }
}
