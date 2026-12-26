"""Per-design spacing, shadows, and motion for shipped themes."""


def _system_geometry(slug: str) -> dict:
    return {
        'greenhouse': {
            'od-space-5': '0.9rem',
            'od-shadow-md': '0 8px 22px rgba(0, 24, 12, 0.38)', 'od-motion-base': '180ms',
        },
        'afterglow': {
            'od-space-4': '0.5rem', 'od-space-5': '0.68rem',
            'od-shadow-md': '0 4px 0 rgba(0, 0, 0, 0.52)', 'od-motion-base': '110ms',
        },
        'monochrome': {
            'od-shadow-sm': 'none', 'od-shadow-md': 'none',
            'od-shadow-lg': 'none', 'od-motion-base': '140ms',
        },
        'signal': {
            'od-space-4': '0.55rem',
            'od-shadow-md': '0 7px 18px rgba(30, 16, 4, 0.48)', 'od-motion-base': '170ms',
        },
        'tape-deck': {
            'od-space-5': '1.1rem',
            'od-shadow-md': '0 8px 22px rgba(28, 10, 44, 0.44)', 'od-motion-base': '220ms',
        },
        'tideglass': {
            'od-space-5': '1rem', 'od-space-6': '1.45rem',
            'od-shadow-md': '0 8px 24px rgba(2, 20, 32, 0.40)', 'od-motion-base': '170ms',
        },
        'deep-space': {
            'od-space-5': '1.1rem', 'od-space-6': '1.6rem',
            'od-shadow-md': '0 7px 24px rgba(0, 22, 44, 0.42)', 'od-motion-base': '190ms',
        },
        'daybreak': {
            'od-space-5': '1rem', 'od-motion-base': '170ms',
        },
        'beacon': {
            'od-space-5': '1rem', 'od-shadow-md': '0 7px 22px rgba(2, 10, 26, 0.46)', 'od-motion-base': '160ms',
        },
        'hearth': {
            'od-space-5': '1.05rem', 'od-shadow-md': '0 8px 24px rgba(4, 8, 20, 0.48)', 'od-motion-base': '210ms',
        },
        'lantern': {
            'od-space-5': '1rem', 'od-shadow-md': '0 8px 24px rgba(14, 4, 20, 0.5)', 'od-motion-base': '190ms',
        },
        'blackout': {
            'od-shadow-sm': 'none', 'od-shadow-md': 'none',
            'od-shadow-lg': '0 0 0 1px rgba(255, 255, 255, 0.14)', 'od-motion-base': '130ms',
        },
    }.get(slug, {})