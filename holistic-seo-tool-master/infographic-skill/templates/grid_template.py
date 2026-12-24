"""
grid_template.py
Renders a 3×2 card grid infographic — ideal for:
  "Treatment Options", "Types of X", "Features of Y", "Programs Available"

Layout: Dark navy background, top header bar with logo, 6-card grid, footer
"""

import math
from PIL import Image, ImageDraw
from .base_renderer import (
    make_canvas, load_font, get_color, get_logo,
    draw_logo_box, draw_footer, draw_rounded_rect,
    text_width, text_height, wrap_text
)


def render(brand: dict, section: dict) -> Image.Image:
    """
    Render a grid-style infographic.

    Args:
        brand: Loaded brand config dict
        section: {
            "heading": str,           # Section title → infographic title
            "items": list[str],       # Up to 6 items (title — desc format)
            "stat_label": str,        # Optional stat shown top-right (e.g., "6")
            "stat_sublabel": str,     # Optional label under stat
            "article_title": str,     # Optional eyebrow tag
        }

    Returns:
        PIL.Image.Image ready to save
    """
    img, draw, W, H = make_canvas(brand)

    # Override background to navy for dark theme
    primary = get_color(brand, 'primary')
    img = Image.new('RGB', (W, H), primary)
    draw = ImageDraw.Draw(img)

    tmpl = brand.get('grid_template', {})

    # ─── Colors ───────────────────────────────────────────────────────────────
    accent       = get_color(brand, 'accent')
    accent_light = get_color(brand, 'accent_light')
    white        = (255, 255, 255)
    card_bg      = (75, 98, 120)    # Slightly lighter than primary

    # ─── Subtle wave background ───────────────────────────────────────────────
    _draw_wave_bg(img, draw, accent, W, H)

    # ─── Top header bar ───────────────────────────────────────────────────────
    HEADER_H = 88
    draw.rectangle([0, 0, W, HEADER_H], fill=(50, 67, 85))
    draw.line([(0, HEADER_H), (W, HEADER_H)], fill=accent, width=1)

    # Logo in header
    margin = 46
    logo_width = 122
    logo = get_logo(brand, logo_width)
    logo_pad = 7
    logo_x = margin
    logo_y = (HEADER_H - logo.height) // 2
    draw.rounded_rectangle(
        [logo_x - logo_pad, logo_y - logo_pad,
         logo_x + logo.width + logo_pad, logo_y + logo.height + logo_pad],
        radius=5, fill=white
    )
    img.paste(logo, (logo_x, logo_y))

    # Title block
    tag_x = logo_x + logo.width + logo_pad + 20
    tag_fnt = load_font(brand, 'sans_condensed_bold', 10)
    tag = (section.get('article_title', '') or 'Article Infographic')[:40].upper()
    draw.text((tag_x, logo_y + 2), tag, font=tag_fnt, fill=accent)

    heading = section.get('heading', 'Key Information')
    heading_fnt = load_font(brand, 'serif_bold', 24)
    draw.text((tag_x, logo_y + 20), heading, font=heading_fnt, fill=white)

    # Stat block (top right)
    items = section.get('items', [])
    item_count = len(items[:tmpl.get('max_items', 6)])
    stat = section.get('stat_label', str(item_count))
    stat_sub = section.get('stat_sublabel', 'KEY POINTS')

    stat_fnt = load_font(brand, 'serif_bold', 36)
    stat_lbl_fnt = load_font(brand, 'sans_condensed_bold', 10)

    stat_x = W - 130
    sw = text_width(draw, stat, stat_fnt)
    draw.text((stat_x + (80 - sw) // 2, 14), stat,
              font=stat_fnt, fill=accent_light)

    sub_lines = stat_sub.upper().split()
    sub_y = 58
    for sub_word in sub_lines[:2]:
        lw = text_width(draw, sub_word, stat_lbl_fnt)
        draw.text((stat_x + (80 - lw) // 2, sub_y),
                  sub_word, font=stat_lbl_fnt, fill=(180, 200, 200))
        sub_y += 14

    # ─── Card grid ────────────────────────────────────────────────────────────
    cols = tmpl.get('columns', 3)
    rows = tmpl.get('rows', 2)
    grid_top = HEADER_H + 12
    grid_bottom = H - 54
    grid_left = margin - 8
    grid_right = W - margin + 8
    gap = 12

    card_w = (grid_right - grid_left - gap * (cols - 1)) // cols
    card_h = (grid_bottom - grid_top - gap * (rows - 1)) // rows

    items_to_render = items[:cols * rows]
    # Pad if needed
    while len(items_to_render) < cols * rows:
        items_to_render.append('')

    ct_fnt  = load_font(brand, 'serif_bold', 14)
    cd_fnt  = load_font(brand, 'sans_regular', 12)
    ic_fnt  = load_font(brand, 'sans_bold', 14)
    max_chars = tmpl.get('max_desc_chars', 120)

    for i, item in enumerate(items_to_render):
        col = i % cols
        row = i // cols
        cx0 = grid_left + col * (card_w + gap)
        cy0 = grid_top + row * (card_h + gap)
        cx1 = cx0 + card_w
        cy1 = cy0 + card_h

        # Card background
        draw.rounded_rectangle([cx0, cy0, cx1, cy1],
                               radius=9, fill=card_bg,
                               outline=(*accent, 50), width=1)

        # Left accent bar
        draw.rounded_rectangle([cx0, cy0 + 6, cx0 + 3, cy1 - 6],
                               radius=1, fill=accent)

        if not item:
            continue

        # Parse item: "Title — Description" or just "Title"
        if ' — ' in item:
            item_title, item_desc = item.split(' — ', 1)
        elif ' - ' in item and len(item) > 40:
            item_title, item_desc = item.split(' - ', 1)
        else:
            item_title = item[:60]
            item_desc = ''

        px = cx0 + 16
        py = cy0 + 22

        # Icon circle with initial letter
        ic_char = item_title.strip()[0].upper() if item_title.strip() else '•'
        ic_cx = cx0 + 28
        ic_cy = py + 12
        draw.ellipse([ic_cx - 14, ic_cy - 14, ic_cx + 14, ic_cy + 14],
                     fill=accent)
        iw = text_width(draw, ic_char, ic_fnt)
        ih = text_height(draw, ic_char, ic_fnt)
        draw.text((ic_cx - iw // 2, ic_cy - ih // 2 - 1),
                  ic_char, font=ic_fnt, fill=primary)

        # Title
        draw.text((px, py + 32), item_title.strip()[:50],
                  font=ct_fnt, fill=accent_light)

        # Description
        if item_desc:
            wrapped = wrap_text(item_desc.strip()[:max_chars], 34)
            desc_y = py + 52
            for line in wrapped[:3]:
                draw.text((px, desc_y), line,
                          font=cd_fnt, fill=(200, 220, 220))
                desc_y += 17

    # ─── Footer ───────────────────────────────────────────────────────────────
    draw.line([(0, H - 50), (W, H - 50)], fill=(*accent, 50), width=1)
    _draw_dark_footer(draw, brand, H, margin, W, accent, primary,
                      accent_light, stat_lbl_fnt)

    return img


def _draw_wave_bg(img: Image.Image, draw: ImageDraw.Draw,
                  accent: tuple, W: int, H: int) -> None:
    """Draw a subtle wave polygon at the bottom of the image."""
    import math
    wave_points = []
    for x in range(W + 1):
        y = H - 80 + int(math.sin(x * math.pi / 200) * 20)
        wave_points.append((x, y))
    wave_points.append((W, H))
    wave_points.append((0, H))

    wave_img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    wave_draw = ImageDraw.Draw(wave_img)
    wave_draw.polygon(wave_points, fill=(*accent, 14))
    img.paste(Image.alpha_composite(img.convert('RGBA'), wave_img).convert('RGB'))


def _draw_dark_footer(draw, brand, H, margin, W,
                      accent, primary, accent_light, lbl_fnt):
    """Draw footer for dark-background grid template."""
    site = brand.get('site', {})
    name = site.get('name', '').upper()
    cta = site.get('cta_dark', site.get('cta', 'Learn More'))
    url = site.get('url', '')

    fl_fnt = lbl_fnt
    cta_fnt = fl_fnt

    draw.text((margin, H - 34), name, font=fl_fnt, fill=(155, 175, 185))

    cta_w = _tw(draw, cta, cta_fnt) + 32
    cta_x = (W - cta_w) // 2
    draw.rounded_rectangle([cta_x, H - 42, cta_x + cta_w, H - 14],
                            radius=14, fill=accent)
    draw.text((cta_x + 16, H - 37), cta, font=cta_fnt, fill=primary)

    url_fnt = fl_fnt
    uw = _tw(draw, url, url_fnt)
    draw.text((W - margin - uw, H - 34), url, font=url_fnt, fill=accent_light)


def _tw(draw, text, fnt):
    bbox = draw.textbbox((0, 0), text, font=fnt)
    return bbox[2] - bbox[0]
