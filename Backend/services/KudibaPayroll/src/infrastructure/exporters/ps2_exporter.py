from datetime import date
from decimal import Decimal
from typing import Dict, List, Any


def _sanitize_ps2_field(value: Any, max_len: int) -> str:
    cleaned = "".join(
        ch for ch in str(value or "") if ord(ch) >= 0x20 and ord(ch) != 0x7F
    )
    return cleaned[:max_len]


class Ps2Exporter:
    @classmethod
    def generate(
        cls,
        ordenante_empresa: str,
        ordenante_nif: str,
        ordenante_iban: str,
        data_execucao: date,
        payslips_data: List[Dict[str, Any]],
    ) -> str:
        lines: List[str] = []

        safe_nif = _sanitize_ps2_field(ordenante_nif, 14)
        safe_empresa = _sanitize_ps2_field(ordenante_empresa, 30)
        safe_iban = _sanitize_ps2_field(ordenante_iban, 25)

        header = (
            f"0"
            f"{data_execucao.strftime('%Y%m%d')}"
            f"{safe_nif:<14}"
            f"{safe_empresa:<30}"
            f"{safe_iban:<25}"
        )
        lines.append(header)

        total_centimos = 0
        total_registos = 0

        for p in payslips_data:
            net_amount = p["net_salary"] if isinstance(p["net_salary"], Decimal) else Decimal(str(p["net_salary"]))
            centimos = int(net_amount * 100)
            total_centimos += centimos
            total_registos += 1

            beneficiary_iban = _sanitize_ps2_field(p.get("iban", ""), 25)
            beneficiary_name = _sanitize_ps2_field(p.get("full_name", ""), 30)
            reference = _sanitize_ps2_field(
                p.get("reference", f"VENCIMENTO-{data_execucao.strftime('%Y%m')}"), 30
            )

            record = (
                f"1"
                f"{beneficiary_iban:<25}"
                f"{beneficiary_name:<30}"
                f"{centimos:015d}"
                f"{reference:<30}"
            )
            lines.append(record)

        # Registro Tipo 9 - Rodapé e Totais de Controlo
        trailer = (
            f"9"
            f"{total_registos:06d}"
            f"{total_centimos:018d}"
        )
        lines.append(trailer)

        return "\r\n".join(lines) + "\r\n"
