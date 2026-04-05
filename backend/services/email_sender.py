"""SMTP email helper for checkout confirmation emails."""
from __future__ import annotations

import base64
import html as html_module
import logging
import re
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

logger = logging.getLogger("email_sender")

# Browsers often block plain bot UAs; use a common Chrome UA for page + image fetches.
_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)


def _fetch_page_html(url: str, max_bytes: int = 120_000) -> str | None:
    if not url:
        return None
    try:
        import urllib.request

        req = urllib.request.Request(url, headers={"User-Agent": _UA, "Accept": "text/html,application/xhtml+xml"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.read(max_bytes).decode("utf-8", errors="ignore")
    except Exception as e:
        logger.debug("Could not fetch page HTML for image: %s", e)
        return None


def _extract_candidate_image_urls(page_html: str) -> list[str]:
    """Collect og:image, twitter:image, etc. from HTML."""
    if not page_html:
        return []
    patterns = [
        r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\'](https?://[^"\']+)["\']',
        r'<meta[^>]+content=["\'](https?://[^"\']+)["\'][^>]+property=["\']og:image["\']',
        r'<meta[^>]+property=["\']og:image:secure_url["\'][^>]+content=["\'](https?://[^"\']+)["\']',
        r'<meta[^>]+name=["\']twitter:image["\'][^>]+content=["\'](https?://[^"\']+)["\']',
        r'<meta[^>]+content=["\'](https?://[^"\']+)["\'][^>]+name=["\']twitter:image["\']',
        r'<meta[^>]+property=["\']twitter:image["\'][^>]+content=["\'](https?://[^"\']+)["\']',
    ]
    seen: set[str] = set()
    out: list[str] = []
    for p in patterns:
        for m in re.finditer(p, page_html, re.I):
            u = m.group(1).strip()
            if u.startswith("http") and u not in seen:
                seen.add(u)
                out.append(u)
    return out


def _download_as_data_uri(image_url: str, max_bytes: int = 200_000) -> str | None:
    """Download image bytes and return a data: URI for reliable inline display in email clients."""
    if not image_url or not image_url.startswith("http"):
        return None
    try:
        import urllib.request

        req = urllib.request.Request(
            image_url,
            headers={
                "User-Agent": _UA,
                "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            ctype = (resp.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip()
            data = resp.read(max_bytes)
        if not data or len(data) < 80:
            return None
        if not ctype.startswith("image/"):
            ctype = "image/jpeg"
        b64 = base64.b64encode(data).decode("ascii")
        return f"data:{ctype};base64,{b64}"
    except Exception as e:
        logger.debug("Image download failed for %s: %s", image_url[:80], e)
        return None


def _resolve_product_image_data_uri(product_url: str) -> str | None:
    """
    Load product (or search) page HTML, find social preview image URLs, download one image
    and return a data: URI so the email shows a picture even when remote images are blocked.
    """
    if not product_url:
        return None
    page_html = _fetch_page_html(product_url)
    if not page_html:
        return None
    candidates = _extract_candidate_image_urls(page_html)
    for img_url in candidates:
        data_uri = _download_as_data_uri(img_url)
        if data_uri:
            logger.info("Embedded product image from %s", img_url[:100])
            return data_uri
    return None


def send_checkout_confirmation_email(
    *,
    to_email: str,
    product_name: str,
    retailer: str,
    price: float,
    savings: float,
    confirm_url: str,
    product_url: str = "",
    smtp_host: str,
    smtp_port: int,
    smtp_user: str,
    smtp_pass: str,
) -> bool:
    """Send a confirm-before-purchase email with product name, image (when available), and links."""
    if not smtp_user or not smtp_pass:
        logger.warning("SMTP credentials not configured — skipping email send")
        return False

    safe_name = html_module.escape(product_name or "Product")
    safe_retailer = html_module.escape(
        retailer.replace(".com", "").replace(".co.uk", "").title() if retailer else ""
    )
    safe_product_url = html_module.escape(product_url) if product_url else ""
    safe_confirm = html_module.escape(confirm_url)

    price_str = f"${price:.2f}" if price else "—"
    savings_str = f"${savings:.2f} under budget" if savings and savings > 0 else ""
    retailer_display = retailer.replace(".com", "").replace(".co.uk", "").title()

    # Prefer inlined image (data URI) so Gmail etc. still show it without "Load images"
    img_data_uri = _resolve_product_image_data_uri(product_url) if product_url else None

    subject = f"Confirm your order: {product_name}"

    img_block = ""
    if img_data_uri:
        img_block = f"""
      <tr>
        <td align="center" style="padding:0 0 16px 0;">
          <img src="{img_data_uri}" alt="{safe_name}"
               style="max-width:240px;max-height:240px;width:auto;height:auto;object-fit:contain;border:1px solid #e7e7e7;border-radius:8px;padding:10px;background:#fff;display:block;margin:0 auto;" />
        </td>
      </tr>"""

    product_link_row = ""
    if product_url:
        product_link_row = f"""
      <tr>
        <td style="padding:0 0 12px 0;">
          <p style="margin:0;font-size:13px;color:#555;">
            <strong style="color:#111;">Product page:</strong>
            <a href="{safe_product_url}" style="color:#0066c0;word-break:break-all;">{safe_product_url}</a>
          </p>
        </td>
      </tr>"""

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>Confirm your order</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f3f3;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f3f3;padding:20px 0;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0"
               style="background:#ffffff;border:1px solid #ddd;border-radius:4px;overflow:hidden;">

          <!-- Header -->
          <tr>
            <td style="background:#232f3e;padding:14px 24px;">
              <span style="color:#ff9900;font-size:22px;font-weight:bold;letter-spacing:-0.5px;">PriceWar</span>
              <span style="color:#ffffff;font-size:13px;margin-left:10px;opacity:0.7;">Autonomous Shopping Intelligence</span>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:28px 32px 8px 32px;">
              <p style="margin:0 0 8px;font-size:22px;font-weight:bold;color:#111;line-height:1.3;">{safe_name}</p>
              <p style="margin:0 0 20px;font-size:14px;color:#555;">
                Review the item below, then confirm to have Rex place the order.
              </p>
            </td>
          </tr>

          <!-- Product box -->
          <tr>
            <td style="padding:0 32px 24px 32px;">
              <table width="100%" cellpadding="0" cellspacing="0"
                     style="border:1px solid #e7e7e7;border-radius:4px;background:#fafafa;">
                <tr>
                  <td style="padding:20px 24px;">
                    <table width="100%" cellpadding="0" cellspacing="0">{img_block}
                      <tr>
                        <td>
                          <p style="margin:0 0 4px;font-size:11px;color:#888;text-transform:uppercase;letter-spacing:.05em;">Product</p>
                          <p style="margin:0 0 16px;font-size:17px;font-weight:bold;color:#111;line-height:1.35;">{safe_name}</p>
                        </td>
                      </tr>
                      {product_link_row}
                      <tr>
                        <td>
                          <table width="100%" cellpadding="0" cellspacing="0">
                            <tr>
                              <td width="50%" style="padding-right:8px;">
                                <p style="margin:0 0 2px;font-size:11px;color:#888;text-transform:uppercase;letter-spacing:.05em;">Retailer</p>
                                <p style="margin:0;font-size:15px;color:#111;">{safe_retailer}</p>
                              </td>
                              <td width="50%">
                                <p style="margin:0 0 2px;font-size:11px;color:#888;text-transform:uppercase;letter-spacing:.05em;">Price</p>
                                <p style="margin:0;font-size:22px;font-weight:bold;color:#B12704;">{price_str}</p>
                                {f'<p style="margin:2px 0 0;font-size:12px;color:#007600;">You save {savings_str}</p>' if savings_str else ''}
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CTA button -->
          <tr>
            <td align="center" style="padding:0 32px 28px 32px;">
              <a href="{safe_confirm}"
                 style="display:inline-block;background:#FFD814;color:#111;font-size:15px;
                        font-weight:bold;text-decoration:none;padding:12px 40px;
                        border-radius:4px;border:1px solid #F0C14B;">
                Confirm order
              </a>
            </td>
          </tr>

          <!-- Notice -->
          <tr>
            <td style="padding:0 32px 28px 32px;">
              <table width="100%" cellpadding="0" cellspacing="0"
                     style="background:#fffbe6;border:1px solid #f0c14b;border-radius:4px;">
                <tr>
                  <td style="padding:12px 16px;">
                    <p style="margin:0;font-size:13px;color:#555;line-height:1.6;">
                      <strong style="color:#111;">Important:</strong>
                      Clicking "Confirm order" authorises Rex to complete this purchase using your saved payment details.
                      This link expires in <strong>30 minutes</strong>. If you did not request this order, ignore this email.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Divider -->
          <tr><td style="border-top:1px solid #e7e7e7;"></td></tr>

          <!-- Footer -->
          <tr>
            <td style="padding:16px 32px;background:#f7f7f7;">
              <p style="margin:0;font-size:12px;color:#999;text-align:center;line-height:1.6;">
                This email was sent by PriceWar on behalf of your saved account.<br/>
                &copy; PriceWar · Autonomous Shopping Intelligence
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

    plain_lines = [
        "PriceWar — Confirm Your Order",
        "",
        f"Product : {product_name}",
        f"Retailer: {retailer_display}",
        f"Price   : {price_str}",
    ]
    if savings_str:
        plain_lines.append(f"You save: {savings_str}")
    if product_url:
        plain_lines.extend(["", f"Product page (view item):", product_url])
    plain_lines.extend(
        [
            "",
            "Confirm and place the order (this link authorises checkout):",
            confirm_url,
            "",
            "Link expires in 30 minutes. Ignore this email to cancel.",
            "",
            "-- PriceWar Autonomous Shopping Intelligence",
        ]
    )
    plain = "\n".join(plain_lines)

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"PriceWar <{smtp_user}>"
    msg["To"] = to_email
    msg.attach(MIMEText(plain, "plain", "utf-8"))
    msg.attach(MIMEText(html, "html", "utf-8"))

    try:
        with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.login(smtp_user, smtp_pass)
            server.sendmail(smtp_user, to_email, msg.as_string())
        logger.info("Confirmation email sent to %s for %s", to_email, product_name)
        return True
    except smtplib.SMTPAuthenticationError:
        raise RuntimeError("Gmail authentication failed — check SMTP_USER and SMTP_PASS (must be an App Password, not your account password)")
    except smtplib.SMTPException as exc:
        raise RuntimeError(f"SMTP error: {exc}")
    except Exception as exc:
        raise RuntimeError(f"Email send failed: {exc}")
