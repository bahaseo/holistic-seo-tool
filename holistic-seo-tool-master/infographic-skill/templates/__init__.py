"""
Infographic templates package.
Each template module exposes a render(brand, section) -> PIL.Image function.
"""
from .list_template import render as list_render
from .grid_template import render as grid_render
from .stat_template import render as stat_render
from .base_renderer import load_brand, save_image

TEMPLATES = {
    'list': list_render,
    'grid': grid_render,
    'stat': stat_render,
}

def get_template(name: str):
    """Return the render function for a given template name."""
    return TEMPLATES.get(name, list_render)  # Default to list
