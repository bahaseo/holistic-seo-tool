"""
stat_template.py
Renders a statistics/data-focused infographic — ideal for:
  "X% of people...", "According to research...", "By the numbers"

Layout: Dark navy background, giant stat center-left, supporting points right
"""

from PIL import Image, ImageDraw
from .base_renderer import (
    make_canvas, load_font, get_color, get_logo,
    draw_logo_box, draw_footer, draw_wave, draw_rounded_rect,
    text_width, text_height, wrap_text
)


def render(brand: dict, section: dict) -> Image.Image:
    img, draw, W, H = make_canvas(brand)

    # Dark background
    primary = get_color(brand, 'primary')
    img = Image.new('RGB', (W, H), primary)
    draw = ImageDraw.Draw(img)

    accent       = get_color(brand, 'accent')
    accent_light = get_color(brand, 'accent_light')
    white        = (255, 255, 255)
    card_bg      = (75, 98, 120)

    # ─── Header bar ───────────────────────────────────────────────────────────
    HEADER_H = 80
    draw.rectangle([0, 0, W, HEADER_H], fill=(50, 67, 85))
    draw.line([(0, HEADER_H), (W, HEADER_H)], fill=accent, width=2)

    # Logo
    margin = 40
    logo_width = 110
    logo = get_logo(brand, logo_width)
    logo_pad = 6
    logo_x = margin
    logo_y = (HEADER_H - logo.height) // 2
    draw.rounded_rectangle(
        [logo_x - logo_pad, logo_y - logo_pad,
         logo_x + logo.width + logo_pad, logo_y + logo.height + logo_pad],
        radius=5, fill=white
    )
    img.paste(logo, (logo_x, logo_y))

    # Heading in header
    tag_x = logo_x + logo.width + logo_pad + 20
    tag_fnt = load_font(brand, 'sans_condensed_bold', 12)
    tag = (section.get('article_title', '') or 'By The Numbers')[:40].upper()
    draw.text((tag_x, logo_y + 2), tag, font=tag_fnt, fill=accent)

    heading = section.get('heading', 'Key Statistics')
    heading_fnt = load_font(brand, 'serif_bold', 26)
    draw.text((tag_x, logo_y + 22), heading[:60], font=heading_fnt, fill=white)

    # ─── Left: Big stat ───────────────────────────────────────────────────────
    DIVIDER_X = W // 2 - 30
    content_top = HEADER_H + 30
    content_bottom = H - 54

    # Extract a stat from items or heading
    items = section.get('items', [])
    stat_text, stat_label = _extract_stat(section.get('heading', ''), items)

    stat_fnt = load_font(brand, 'serif_bold', 90)
    stat_x = margin
    stat_area_w = DIVIDER_X - margin - 20

    # Scale down stat if too wide
    sw = text_width(draw, stat_text, stat_fnt)
    if sw > stat_area_w:
        stat_fnt = load_font(brand, 'serif_bold', 64)
        sw = text_width(draw, stat_text, stat_fnt)

    stat_center_y = (content_top + content_bottom) // 2 - 60
    sx = stat_x + (stat_area_w - sw) // 2
    draw.text((sx, stat_center_y), stat_text, font=stat_fnt, fill=accent_light)

    # Stat label
    lbl_fnt = load_font(brand, 'sans_bold', 16)
    lbl_lines = wrap_text(stat_label, 26)
    lbl_y = stat_center_y + text_height(draw, stat_text, stat_fnt) + 14
    for line in lbl_lines[:3]:
        lw = text_width(draw, line, lbl_fnt)
        draw.text((stat_x + (stat_area_w - lw) // 2, lbl_y), line,
                  font=lbl_fnt, fill=white)
        lbl_y += 24

    # Vertical divider
    div_mid_y = (content_top + content_bottom) // 2
    draw.line([(DIVIDER_X, content_top + 10), (DIVIDER_X, content_bottom - 10)],
              fill=accent, width=2)

    # ─── Right: Supporting points ──────────────────────────────────────────────
    rx = DIVIDER_X + 30
    ry = content_top
    right_w = W - rx - margin

    supporting = items[:4]

    if supporting:
        pt_fnt  = load_font(brand, 'sans_bold', 14)
        pt_desc = load_font(brand, 'sans_regular', 12)
        available = content_bottom - content_top
        pt_h = min(90, available // len(supporting) - 12)
        pt_gap = 12

        for item in supporting:
            # Card background
            draw.rounded_rectangle(
                [rx, ry, rx + right_w, ry + pt_h],
                radius=8, fill=card_bg
            )
            draw.rounded_rectangle(
                [rx, ry, rx + 4, ry + pt_h],
                radius=2, fill=accent
            )

            # Parse title + desc
            if ' — ' in item:
                pt_title, pt_body = item.split(' — ', 1)
            elif ' - ' in item and len(item) > 35:
                pt_title, pt_body = item.split(' - ', 1)
            else:
                pt_title = item[:60]
                pt_body = ''

            draw.text((rx + 14, ry + 10), pt_title[:55],
                      font=pt_fnt, fill=accent_light)

            if pt_body and pt_h >= 60:
                wrapped = wrap_text(pt_body[:100], int(right_w / 7.5))
                desc_y = ry + 32
                for line in wrapped[:2]:
                    draw.text((rx + 14, desc_y), line,
                              font=pt_desc, fill=(200, 218, 218))
                    desc_y += 18

            ry += pt_h + pt_gap
    else:
        # No items — just show a caption
        cap_fnt = load_font(brand, 'sans_regular', 16)
        cap = 'Data-driven insights\nfor better decisions.'
        cap_y = (content_top + content_bottom) // 2 - 20
        for line in cap.split('\n'):
            lw = text_width(draw, line, cap_fnt)
            draw.text((rx + (right_w - lw) // 2, cap_y), line,
                      font=cap_fnt, fill=accent_light)
            cap_y += 26

    # ─── Footer ───────────────────────────────────────────────────────────────
    draw.line([(0, H - 50), (W, H - 50)], fill=(*accent, 60), width=1)

    site = brand.get('site', {})
    fl_fnt = load_font(brand, 'sans_condensed_bold', 13)
    name = site.get('name', '').upper()
    cta  = site.get('cta_dark', site.get('cta', 'Learn More'))
    url  = site.get('url', '')

    draw.text((margin, H - 34), name, font=fl_fnt, fill=(155, 175, 185))

    cta_w = _tw(draw, cta, fl_fnt) + 32
    cta_x = (W - cta_w) // 2
    draw.rounded_rectangle([cta_x, H - 42, cta_x + cta_w, H - 14],
                            radius=14, fill=accent)
    draw.text((cta_x + 16, H - 37), cta, font=fl_fnt, fill=primary)

    uw = _tw(draw, url, fl_fnt)
    draw.text((W - margin - uw, H - 34), url, font=fl_fnt, fill=accent_light)

    return img


def _extract_stat(heading: str, items: list) -> tuple:
    """Pull the main statistic from heading or first item."""
    import re
    # Try to find a percentage or big number in the heading
    m = re.search(r'(\d[\d,\.]*\s*%|\d[\d,\.]*)', heading)
    if m:
        stat = m.group(0).strip()
        label = heading.replace(stat, '').strip(' —-:')
        return stat, label or 'of cases'

    # Try first item
    if items:
        m = re.search(r'(\d[\d,\.]*\s*%|\d[\d,\.]*)', items[0])
        if m:
            stat = m.group(0).strip()
            label = items[0].replace(stat, '').strip(' —-:')
            return stat, label[:60] or 'documented cases'

    # Fallback: item count
    count = len(items)
    return str(count) if count else '?', heading[:50]


def _tw(draw, text, fnt):
    bbox = draw.textbbox((0, 0), text, font=fnt)
    return bbox[2] - bbox[0]
