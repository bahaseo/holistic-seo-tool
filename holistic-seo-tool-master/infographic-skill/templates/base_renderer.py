"""
base_renderer.py
Shared rendering utilities for all infographic templates.
Handles brand loading, logo rendering, fonts, and common drawing helpers.
"""

import json
import math
import textwrap
from PIL import Image, ImageDraw, ImageFont


def load_brand(brand_path: str) -> dict:
    """Load brand configuration from JSON file."""
    with open(brand_path, 'r') as f:
        return json.load(f)


def hex_to_rgb(hex_color: str) -> tuple:
    """Convert hex color string to RGB tuple."""
    hex_color = hex_color.lstrip('#')
    return tuple(int(hex_color[i:i+2], 16) for i in (0, 2, 4))


def get_color(brand: dict, key: str) -> tuple:
    """
    Resolve a color key from brand config.
    Key can be a color name from brand['colors'] or a direct hex string.
    Returns RGB tuple.
    """
    colors = brand.get('colors', {})
    if key in colors:
        return hex_to_rgb(colors[key])
    if key.startswith('#'):
        return hex_to_rgb(key)
    # Fallback
    return (0, 0, 0)


def load_font(brand: dict, style: str, size: int) -> ImageFont.FreeTypeFont:
    """
    Load a font from brand config.
    style options: serif_bold, serif_regular, sans_bold, sans_regular,
                   sans_condensed, sans_condensed_bold
    """
    font_path = brand['fonts'].get(style, brand['fonts']['sans_regular'])
    try:
        return ImageFont.truetype(font_path, size)
    except (IOError, OSError):
        # Fallback to default PIL font
        return ImageFont.load_default()


def get_logo(brand: dict, width: int) -> Image.Image:
    """
    Load and resize the logo from brand config.
    Returns PIL Image with white background applied.
    """
    logo_config = brand.get('logo', {})
    logo_path = logo_config.get('path', 'config/logo.jpg')
    bg_color = logo_config.get('background', '#FFFFFF')

    try:
        logo_orig = Image.open(logo_path).convert('RGBA')
        ratio = width / logo_orig.width
        h = int(logo_orig.height * ratio)
        logo = logo_orig.resize((width, h), Image.LANCZOS)

        # Apply white background
        bg = Image.new('RGBA', (width, h), hex_to_rgb(bg_color) + (255,))
        bg.paste(logo, (0, 0), logo)
        return bg.convert('RGB')
    except (IOError, OSError, FileNotFoundError) as e:
        print(f"Warning: Could not load logo from {logo_path}: {e}")
        # Return a placeholder white rectangle
        return Image.new('RGB', (width, int(width * 0.6)), (255, 255, 255))


def draw_logo_box(img: Image.Image, draw: ImageDraw.Draw, brand: dict,
                  x: int, y: int, width: int) -> int:
    """
    Draw logo with rounded white background box on the image.
    Returns the y coordinate immediately below the logo box.
    """
    logo = get_logo(brand, width)
    logo_config = brand.get('logo', {})
    padding = logo_config.get('padding', 10)
    radius = logo_config.get('border_radius', 7)

    box_x0 = x - padding
    box_y0 = y - padding
    box_x1 = x + logo.width + padding
    box_y1 = y + logo.height + padding

    draw.rounded_rectangle([box_x0, box_y0, box_x1, box_y1],
                            radius=radius, fill=(255, 255, 255))
    img.paste(logo, (x, y))
    return box_y1


def draw_footer(img: Image.Image, draw: ImageDraw.Draw, brand: dict,
                footer_y: int, template: str = 'light') -> None:
    """
    Draw the branded footer with URL and CTA button.
    template: 'light' (dark text on light bg) or 'dark' (light text on dark bg)
    """
    W = img.width
    site = brand.get('site', {})
    url_text = site.get('url', '').upper()
    cta_key = 'cta_dark' if template == 'dark' else 'cta'
    cta_text = site.get(cta_key, site.get('cta', 'Learn More'))

    url_color = get_color(brand, 'accent')
    cta_bg = get_color(brand, 'primary') if template == 'light' else get_color(brand, 'accent')
    cta_text_color = (255, 255, 255) if template == 'light' else get_color(brand, 'primary')

    url_fnt = load_font(brand, 'sans_condensed_bold', 13)
    cta_fnt = load_font(brand, 'sans_condensed_bold', 13)

    margin = 36
    draw.text((margin, footer_y), url_text, font=url_fnt, fill=url_color)

    cta_w = text_width(draw, cta_text, cta_fnt) + 28
    cta_x = W - margin - cta_w
    draw.rounded_rectangle([cta_x, footer_y - 8, cta_x + cta_w, footer_y + 20],
                            radius=14, fill=cta_bg)
    draw.text((cta_x + 14, footer_y), cta_text, font=cta_fnt, fill=cta_text_color)


def draw_wave(draw: ImageDraw.Draw, cx: int, cy: int,
              width: int, color: tuple, line_width: int = 3) -> None:
    """Draw a sine wave decoration (mimics the Riverside Recovery logo wave)."""
    pts = []
    for i in range(width + 1):
        x = cx - width // 2 + i
        y = cy + int(math.sin(i * math.pi / (width / 4)) * 5)
        pts.append((x, y))
    for i in range(len(pts) - 1):
        draw.line([pts[i], pts[i + 1]], fill=color, width=line_width)


def draw_rounded_rect(draw: ImageDraw.Draw, xy: tuple,
                      radius: int = 10, fill=None,
                      outline=None, width: int = 1) -> None:
    """Draw a rounded rectangle."""
    draw.rounded_rectangle(list(xy), radius=radius,
                           fill=fill, outline=outline, width=width)


def text_width(draw: ImageDraw.Draw, text: str, fnt: ImageFont.FreeTypeFont) -> int:
    """Get the pixel width of a text string."""
    bbox = draw.textbbox((0, 0), text, font=fnt)
    return bbox[2] - bbox[0]


def text_height(draw: ImageDraw.Draw, text: str, fnt: ImageFont.FreeTypeFont) -> int:
    """Get the pixel height of a text string."""
    bbox = draw.textbbox((0, 0), text, font=fnt)
    return bbox[3] - bbox[1]


def wrap_text(text: str, max_chars: int) -> list:
    """Wrap text to a maximum character width per line."""
    return textwrap.wrap(text, width=max_chars)


def save_image(img: Image.Image, output_path: str, brand: dict,
               meta: dict = None) -> str:
    """
    Save image in the format specified by brand config.
    Embeds SEO metadata (alt text, title, description, etc.) into PNG text chunks.

    meta dict keys (all optional):
        title        - image title matching section heading
        alt          - alt text description for the image
        description  - longer description / caption
        source_url   - original article URL
        author       - brand/site name
        keywords     - comma-separated keywords
    Returns the actual output path used.
    """
    from PIL.PngImagePlugin import PngInfo

    output_config = brand.get('output', {})
    fmt = output_config.get('format', 'avif').lower()
    quality = output_config.get('quality', 72)
    effort = output_config.get('effort', 6)
    chroma = output_config.get('chroma_subsampling', '4:4:4')
    site = brand.get('site', {})

    # Ensure correct extension
    if not output_path.endswith(f'.{fmt}'):
        output_path = output_path.rsplit('.', 1)[0] + f'.{fmt}'

    # Build PNG metadata
    png_meta = PngInfo()
    if meta:
        title       = meta.get('title', '')
        alt         = meta.get('alt', title)
        description = meta.get('description', alt)
        source_url  = meta.get('source_url', '')
        author      = meta.get('author', site.get('name', ''))
        keywords    = meta.get('keywords', '')
        site_url    = site.get('url', '')

        if title:
            png_meta.add_text('Title', title)
        if alt:
            png_meta.add_text('Description', alt)          # used as alt text
        if description:
            png_meta.add_text('Comment', description)
        if author:
            png_meta.add_text('Author', author)
        if site_url:
            png_meta.add_text('Copyright', f'(c) {author} - {site_url}')
        if source_url:
            png_meta.add_text('Source', source_url)
        if keywords:
            png_meta.add_text('Keywords', keywords)
        # Standard XMP-compatible fields
        png_meta.add_text('Software', 'SEO Infographic Generator')

    try:
        if fmt == 'avif':
            img.save(output_path, format='AVIF', quality=quality,
                     effort=effort, chroma_subsampling=chroma)
        elif fmt == 'webp':
            img.save(output_path, format='WEBP', quality=quality, method=6)
        else:
            # PNG supports full metadata via PngInfo
            img.save(output_path, format='PNG', pnginfo=png_meta)
    except Exception as e:
        print(f"Warning: Could not save as {fmt}: {e}. Falling back to PNG.")
        output_path = output_path.rsplit('.', 1)[0] + '.png'
        img.save(output_path, format='PNG', pnginfo=png_meta)

    return output_path


def make_canvas(brand: dict) -> tuple:
    """
    Create a blank canvas and draw object from brand dimensions.
    Returns (Image, ImageDraw).
    """
    output = brand.get('output', {})
    W = output.get('width', 1204)
    H = output.get('height', 683)
    bg = get_color(brand, 'background')
    img = Image.new('RGB', (W, H), bg)
    draw = ImageDraw.Draw(img)
    return img, draw, W, H
