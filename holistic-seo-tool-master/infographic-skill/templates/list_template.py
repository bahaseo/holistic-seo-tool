"""
list_template.py
Renders a numbered list infographic — 2x resolution for sharp output.
Layout: Left navy panel (logo + headline) + Right light panel (numbered cards)
"""

from PIL import Image, ImageDraw
from .base_renderer import (
    make_canvas, load_font, get_color, get_logo,
    draw_logo_box, draw_footer, draw_wave, draw_rounded_rect,
    text_width, text_height, wrap_text
)


def render(brand: dict, section: dict) -> Image.Image:
    img, draw, W, H = make_canvas(brand)
    tmpl = brand.get('list_template', {})

    # ─── Colors ───────────────────────────────────────────────────────────────
    primary      = get_color(brand, 'primary')
    accent       = get_color(brand, 'accent')
    accent_light = get_color(brand, 'accent_light')
    white        = (255, 255, 255)
    body_text    = get_color(brand, 'body_text')

    LEFT_W = 616   # ~308 × 2

    # ─── Left panel ───────────────────────────────────────────────────────────
    draw.rectangle([0, 0, LEFT_W, H], fill=primary)

    # Logo
    logo_width = 380
    logo_x = (LEFT_W - logo_width) // 2
    logo_y = 72
    logo_bottom = draw_logo_box(img, draw, brand, logo_x, logo_y, logo_width)

    # Eyebrow tag
    tag_text = _generate_tag(section.get('heading', ''))
    tag_fnt = load_font(brand, 'sans_condensed_bold', 26)
    tw = text_width(draw, tag_text, tag_fnt)
    tag_y = logo_bottom + 40
    draw.text(((LEFT_W - tw) // 2, tag_y), tag_text,
              font=tag_fnt, fill=accent_light)

    # Main panel title — large, readable
    title_lines = _format_panel_title(section.get('heading', ''))
    title_fnt = load_font(brand, 'serif_bold', 64)
    title_y = tag_y + 56
    for line in title_lines:
        tw = text_width(draw, line, title_fnt)
        draw.text(((LEFT_W - tw) // 2, title_y), line,
                  font=title_fnt, fill=white)
        title_y += 84

    # Wave decoration
    draw_wave(draw, LEFT_W // 2, title_y + 24, 176, accent_light, 5)

    # Subtitle
    subtitle = 'Recognizing the signs\ncould make all the difference.'
    sub_fnt = load_font(brand, 'sans_condensed', 28)
    sub_y = title_y + 68
    for line in subtitle.split('\n'):
        tw = text_width(draw, line, sub_fnt)
        draw.text(((LEFT_W - tw) // 2, sub_y), line,
                  font=sub_fnt, fill=accent_light)
        sub_y += 44

    # ─── Right panel ──────────────────────────────────────────────────────────
    rx = LEFT_W + 72
    ry = 60

    # Article label (eyebrow)
    label = section.get('article_title', 'Key Points to Know')[:40].upper()
    label_fnt = load_font(brand, 'sans_condensed_bold', 24)
    draw.text((rx, ry), label, font=label_fnt, fill=accent)
    ry += 48

    # Main heading
    heading = section.get('heading', 'Key Information')
    heading_fnt = load_font(brand, 'serif_bold', 52)
    max_heading_w = W - rx - 72
    heading_lines = _wrap_heading(draw, heading, heading_fnt, max_heading_w)
    for hline in heading_lines:
        draw.text((rx, ry), hline, font=heading_fnt, fill=primary)
        ry += 72

    # Divider
    draw.line([(rx, ry), (W - 72, ry)], fill=accent_light, width=4)
    ry += 36

    # ─── Numbered cards ───────────────────────────────────────────────────────
    items = section.get('items', [])[:5]
    if not items:
        items = ['No content available']

    available_h = H - ry - 96
    n = len(items)
    card_gap = 20
    card_h = min(200, (available_h - card_gap * (n - 1)) // n)
    card_h = max(144, card_h)

    num_fnt    = load_font(brand, 'serif_bold', 52)
    title_fnt2 = load_font(brand, 'sans_bold', 30)
    desc_fnt   = load_font(brand, 'sans_regular', 26)

    for i, item in enumerate(items):
        num = f"{i+1:02d}"

        # Split on em-dash or long hyphen
        if ' — ' in item:
            item_title, item_desc = item.split(' — ', 1)
        elif ' - ' in item and len(item) > 40:
            item_title, item_desc = item.split(' - ', 1)
        else:
            item_title = item[:70] if len(item) > 70 else item
            item_desc = ''

        card_x0 = rx
        card_x1 = W - 72
        card_y0 = ry
        card_y1 = ry + card_h

        # White card
        draw_rounded_rect(draw, [card_x0, card_y0, card_x1, card_y1],
                          radius=16, fill=white)
        # Accent left bar
        draw.rounded_rectangle([card_x0, card_y0, card_x0 + 8, card_y1],
                               radius=4, fill=accent)

        # Title
        text_x = card_x0 + 120
        title_top = card_y0 + 26
        draw.text((text_x, title_top), item_title[:70], font=title_fnt2, fill=primary)

        # Number — aligned with title top
        draw.text((card_x0 + 28, title_top), num, font=num_fnt, fill=accent)

        # Description — only if room
        if item_desc and card_h >= 160:
            wrapped = wrap_text(item_desc[:140], 72)
            desc_y = title_top + 48
            for line in wrapped[:2]:
                draw.text((text_x, desc_y), line, font=desc_fnt, fill=body_text)
                desc_y += 38

        ry = card_y1 + card_gap

    # ─── Footer ───────────────────────────────────────────────────────────────
    draw_footer(img, draw, brand, H - 52, template='light')

    return img


def _generate_tag(heading: str) -> str:
    h = heading.lower()
    if any(w in h for w in ['sign', 'symptom', 'warning']):
        return "WARNING SIGNS TO WATCH FOR"
    elif any(w in h for w in ['benefit', 'advantage']):
        return "KEY BENEFITS"
    elif any(w in h for w in ['step', 'how to', 'guide']):
        return "STEP-BY-STEP GUIDE"
    elif any(w in h for w in ['tip', 'advice']):
        return "EXPERT TIPS"
    elif any(w in h for w in ['cause', 'reason']):
        return "CAUSES & REASONS"
    elif any(w in h for w in ['risk', 'health', 'danger']):
        return "HEALTH RISKS"
    else:
        return "KEY POINTS"


def _format_panel_title(heading: str) -> list:
    words = heading.split()
    if len(words) <= 2:
        return [heading]
    if len(words) <= 4:
        mid = len(words) // 2
        return [' '.join(words[:mid]), ' '.join(words[mid:])]
    lines = [' '.join(words[:2]), ' '.join(words[2:4])]
    if len(words) > 4:
        lines.append(' '.join(words[4:7]))
    return lines[:3]


def _wrap_heading(draw, text: str, fnt, max_w: int) -> list:
    words = text.split()
    lines = []
    current = ''
    for word in words:
        test = (current + ' ' + word).strip()
        if text_width(draw, test, fnt) <= max_w:
            current = test
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines[:3]
