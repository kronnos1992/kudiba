use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use sha2::{Digest, Sha256};
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::config::Config;
use crate::domain::error::DomainError;

pub struct KeyVault {
    key_bytes: Zeroizing<[u8; 32]>,
    rng: SystemRandom,
}

impl KeyVault {
    pub fn from_config(config: &Config) -> Result<Self, DomainError> {
        let raw_key = config.agt_key_encryption_key.as_deref();
        match raw_key {
            Some(secret) => Self::from_secret(secret),
            None => {
                if config.is_production() {
                    Err(DomainError::Crypto(
                        "AGT_KEY_ENCRYPTION_KEY é obrigatória em produção para cifrar chaves privadas AGT por contribuinte.".to_string(),
                    ))
                } else {
                    tracing::warn!(
                        "AGT_KEY_ENCRYPTION_KEY não configurada: a derivar chave de cofre a partir de INTERNAL_GATEWAY_SECRET (apenas desenvolvimento/homologação)"
                    );
                    let derived = Sha256::digest(config.internal_gateway_secret.as_bytes());
                    let mut bytes = Zeroizing::new([0u8; 32]);
                    bytes.copy_from_slice(&derived);
                    Ok(Self {
                        key_bytes: bytes,
                        rng: SystemRandom::new(),
                    })
                }
            }
        }
    }

    pub fn from_secret(secret: &str) -> Result<Self, DomainError> {
        let trimmed = secret.trim();
        if trimmed.is_empty() {
            return Err(DomainError::Crypto(
                "AGT_KEY_ENCRYPTION_KEY não pode estar vazia.".to_string(),
            ));
        }

        let mut bytes = Zeroizing::new([0u8; 32]);
        if let Some(decoded) = decode_hex_32(trimmed) {
            bytes.copy_from_slice(&decoded);
        } else if let Ok(decoded) = BASE64.decode(trimmed) {
            if decoded.len() == 32 {
                bytes.copy_from_slice(&decoded);
            } else if trimmed.len() >= 32 {
                let derived = Sha256::digest(trimmed.as_bytes());
                bytes.copy_from_slice(&derived);
            } else {
                return Err(DomainError::Crypto(
                    "AGT_KEY_ENCRYPTION_KEY deve ter 32 bytes (64 hex / Base64) ou pelo menos 32 caracteres.".to_string(),
                ));
            }
        } else if trimmed.len() >= 32 {
            let derived = Sha256::digest(trimmed.as_bytes());
            bytes.copy_from_slice(&derived);
        } else {
            return Err(DomainError::Crypto(
                "AGT_KEY_ENCRYPTION_KEY deve ter 32 bytes (64 hex / Base64) ou pelo menos 32 caracteres.".to_string(),
            ));
        }

        Ok(Self {
            key_bytes: bytes,
            rng: SystemRandom::new(),
        })
    }

    pub fn encrypt_for_tenant(
        &self,
        tenant_id: Uuid,
        plaintext: &[u8],
    ) -> Result<(Vec<u8>, Vec<u8>), DomainError> {
        let mut nonce_bytes = [0u8; NONCE_LEN];
        self.rng.fill(&mut nonce_bytes).map_err(|_| {
            DomainError::Crypto(
                "Falha ao gerar nonce criptográfico para o cofre de chaves.".to_string(),
            )
        })?;

        let unbound = UnboundKey::new(&AES_256_GCM, self.key_bytes.as_ref()).map_err(|_| {
            DomainError::Crypto("Falha ao inicializar chave AES-256-GCM.".to_string())
        })?;
        let key = LessSafeKey::new(unbound);
        let nonce = Nonce::assume_unique_for_key(nonce_bytes);

        let mut in_out = plaintext.to_vec();
        key.seal_in_place_append_tag(nonce, Aad::from(tenant_id.as_bytes()), &mut in_out)
            .map_err(|_| DomainError::Crypto("Falha ao cifrar chave privada AGT.".to_string()))?;

        Ok((in_out, nonce_bytes.to_vec()))
    }

    pub fn decrypt_for_tenant(
        &self,
        tenant_id: Uuid,
        ciphertext: &[u8],
        nonce_slice: &[u8],
    ) -> Result<Zeroizing<Vec<u8>>, DomainError> {
        if nonce_slice.len() != NONCE_LEN {
            return Err(DomainError::Crypto(
                "Nonce de encriptação inválido para chave AGT do contribuinte.".to_string(),
            ));
        }
        let mut nonce_bytes = [0u8; NONCE_LEN];
        nonce_bytes.copy_from_slice(nonce_slice);

        let unbound = UnboundKey::new(&AES_256_GCM, self.key_bytes.as_ref()).map_err(|_| {
            DomainError::Crypto("Falha ao inicializar chave AES-256-GCM.".to_string())
        })?;
        let key = LessSafeKey::new(unbound);
        let nonce = Nonce::assume_unique_for_key(nonce_bytes);

        let mut buffer = Zeroizing::new(ciphertext.to_vec());
        let decrypted_len = key
            .open_in_place(nonce, Aad::from(tenant_id.as_bytes()), buffer.as_mut_slice())
            .map_err(|_| {
                DomainError::Crypto(
                    "Falha ao decifrar chave privada AGT do contribuinte (chave mestra ou tenant incompatível).".to_string(),
                )
            })?
            .len();

        buffer.truncate(decrypted_len);
        Ok(buffer)
    }
}

fn decode_hex_32(input: &str) -> Option<[u8; 32]> {
    if input.len() != 64 || !input.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut out = [0u8; 32];
    let (chunks, _) = input.as_bytes().as_chunks::<2>();
    for (idx, chunk) in chunks.iter().enumerate() {
        let hex_str = std::str::from_utf8(chunk).ok()?;
        out[idx] = u8::from_str_radix(hex_str, 16).ok()?;
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cifra_e_decifra_chave_isolada_por_tenant() {
        let hex_key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        let vault = KeyVault::from_secret(hex_key).expect("vault válido");
        let tenant_a = Uuid::new_v4();
        let tenant_b = Uuid::new_v4();
        let secret = b"-----BEGIN PRIVATE KEY-----\nMIIEv...\n-----END PRIVATE KEY-----";

        let (ciphertext, nonce) = vault.encrypt_for_tenant(tenant_a, secret).expect("cifrado");
        assert_ne!(ciphertext.as_slice(), secret);

        let plain = vault
            .decrypt_for_tenant(tenant_a, &ciphertext, &nonce)
            .expect("decifrado");
        assert_eq!(plain.as_slice(), secret);

        assert!(vault
            .decrypt_for_tenant(tenant_b, &ciphertext, &nonce)
            .is_err());
    }

    #[test]
    fn rejeita_chave_mestra_em_falta_em_producao() {
        let mut config = Config::from_env();
        config.environment = "production".to_string();
        config.agt_key_encryption_key = None;
        assert!(KeyVault::from_config(&config).is_err());
    }
}
