import logging
import re

_PATTERNS = [
    (re.compile(r"(Bearer\s+)[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+", re.IGNORECASE), r"\1[REDACTED_JWT]"),
    (re.compile(r"\beyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\b"), "[REDACTED_JWT]"),
    (
        re.compile(
            r'(["\']?(?:password|passwd|secret|refresh_token|access_token|agt_password|api_key|private_key|totp_code|recovery_code)["\']?\s*[:=]\s*["\']?)([^"\'\s,&}]+)',
            re.IGNORECASE,
        ),
        r"\1[REDACTED]",
    ),
    (re.compile(r"\bAO06\d{21}\b"), "[REDACTED_IBAN]"),
    (re.compile(r"\b\d{9}[A-Z]{2}\d{3}\b"), "[REDACTED_BI]"),
    (re.compile(r"\b([A-Za-z0-9._%+-]{2})[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b"), r"\1***\2"),
]


def redact_pii(text: str) -> str:
    if not text:
        return text
    redacted = text
    for pattern, replacement in _PATTERNS:
        redacted = pattern.sub(replacement, redacted)
    return redacted


class PiiRedactionFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_pii(record.msg)
        if record.args:
            if isinstance(record.args, dict):
                record.args = {
                    k: redact_pii(v) if isinstance(v, str) else v
                    for k, v in record.args.items()
                }
            elif isinstance(record.args, tuple):
                record.args = tuple(
                    redact_pii(arg) if isinstance(arg, str) else arg
                    for arg in record.args
                )
        return True


def install_pii_log_redaction() -> None:
    root = logging.getLogger()
    if not any(isinstance(f, PiiRedactionFilter) for f in root.filters):
        root.addFilter(PiiRedactionFilter())
    for logger_name in ("uvicorn", "uvicorn.error", "uvicorn.access", "fastapi", "src"):
        target = logging.getLogger(logger_name)
        if not any(isinstance(f, PiiRedactionFilter) for f in target.filters):
            target.addFilter(PiiRedactionFilter())
