// Security & sanitization utilities for URLs, images, spreadsheets, and JSON payloads

export function sanitizeExternalUrl(url, fallback = '#') {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
    return fallback;
  } catch (e) {
    return fallback;
  }
}

export function sanitizePhoneDigits(val) {
  return String(val || '').replace(/[^0-9]/g, '');
}

export function sanitizeEmail(val) {
  const trimmed = String(val || '').trim();
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function sanitizeSvgContent(svgText) {
  if (typeof svgText !== 'string') return '';
  let clean = svgText;
  // Remove dangerous active elements & embedded HTML
  clean = clean.replace(/<\s*(script|foreignObject|iframe|object|embed|applet)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '');
  clean = clean.replace(/<\s*(script|foreignObject|iframe|object|embed|applet)[^>]*\/?\s*>/gi, '');
  // Remove inline event handlers (onload=, onclick=, onerror=, etc.)
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Remove javascript: or data:text/html URIs in href/xlink:href
  clean = clean.replace(/(xlink:href|href)\s*=\s*(['"])\s*(?:javascript:|vbscript:|data:text\/html)[\s\S]*?\2/gi, '$1=$2#$2');
  return clean;
}

export function sanitizeImageUrl(url, fallback = '') {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/images/')) return trimmed;

  if (/^data:image\/(png|jpe?g|webp|gif|bmp|avif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch (e) {}

  return fallback;
}

export function sanitizeSpreadsheetCell(value) {
  if (typeof value !== 'string') return value;
  // Prevent CSV/Excel Formula Injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

export function stripPrototypeKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripPrototypeKeys);
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const key of Object.keys(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        continue;
      }
      clean[key] = stripPrototypeKeys(value[key]);
    }
    return clean;
  }
  return value;
}
