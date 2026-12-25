import { validationError } from '../utils/ApiError.js';
import {
  EMAIL_PATTERN,
  MAX_PASSWORD_BYTES,
  SPEC_NAME_PATTERN,
  isAcceptablePassword,
  isBlank,
  isPlainObject,
  labelFor,
  parseWholeNumber,
} from './checks.js';

/**
 * Reads a request body or query string one field at a time. Each method checks one
 * field, notes a problem when the value is wrong and returns the cleaned value (or
 * undefined). A validator reads every field it knows, then calls assertValid(), so
 * the client gets all problems in one response and unknown fields are never used.
 *
 * Options shared by the methods: label (name used in messages), optional (a missing
 * value is fine) and nullable (null or an empty text is returned as null, which
 * means "clear this field").
 */
export class FieldReader {
  #source;
  #path;
  #fromQuery;

  constructor(source, { path = '', problems = [], fromQuery = false } = {}) {
    this.#source = source;
    this.#path = path;
    this.#fromQuery = fromQuery;
    this.problems = problems;
  }

  /** True when the client sent the field at all, even as null or empty text. */
  has(key) {
    return this.#source[key] !== undefined;
  }

  /** Records a problem for a field. Returns undefined so callers can `return this.fail(...)`. */
  fail(key, message) {
    this.problems.push({ field: `${this.#path}${key}`, message });
    return undefined;
  }

  /** Throws one VALIDATION_ERROR that lists every problem noted so far. */
  assertValid() {
    if (this.problems.length > 0) throw validationError(this.problems);
  }

  string(key, options = {}) {
    const { label = labelFor(key), min = 1, max = 200, pattern, hint, trim = true } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    if (typeof found.value !== 'string') return this.fail(key, `${label} must be text`);
    const text = trim ? found.value.trim() : found.value;
    if (text.length < min) return this.fail(key, `${label} must be at least ${min} characters`);
    if (text.length > max) return this.fail(key, `${label} must be at most ${max} characters`);
    if (pattern && !pattern.test(text)) return this.fail(key, hint ?? `${label} is not valid`);
    return text;
  }

  /** A valid address, returned in lower case. */
  email(key, options = {}) {
    const text = this.string(key, { ...options, max: 254 });
    if (text === undefined) return undefined;
    if (!EMAIL_PATTERN.test(text)) return this.fail(key, 'Enter a valid email address');
    return text.toLowerCase();
  }

  /** A new password. Never trimmed: spaces are part of it. */
  password(key) {
    const found = this.#find(key, 'Password', {});
    if (!found.present) return found.value;

    if (typeof found.value !== 'string') return this.fail(key, 'Password must be text');
    if (!isAcceptablePassword(found.value)) {
      return this.fail(
        key,
        'Password must be at least 8 characters and include a letter and a digit',
      );
    }
    if (Buffer.byteLength(found.value) > MAX_PASSWORD_BYTES) {
      return this.fail(key, `Password must be at most ${MAX_PASSWORD_BYTES} bytes long`);
    }
    return found.value;
  }

  /** A whole number. JSON bodies must send a number; query strings send digits. */
  integer(key, options = {}) {
    const { label = labelFor(key), min = 0, max } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    const number = this.#fromQuery ? parseWholeNumber(found.value) : found.value;
    if (!Number.isSafeInteger(number)) return this.fail(key, `${label} must be a whole number`);
    if (number < min || (max !== undefined && number > max)) {
      const range = max === undefined ? `${min} or more` : `between ${min} and ${max}`;
      return this.fail(key, `${label} must be ${range}`);
    }
    return number;
  }

  oneOf(key, allowed, options = {}) {
    const { label = labelFor(key) } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    if (!allowed.includes(found.value)) {
      return this.fail(key, `${label} must be one of: ${allowed.join(', ')}`);
    }
    return found.value;
  }

  /** A true/false switch in a query string. */
  flag(key, options = {}) {
    const { label = labelFor(key) } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    if (found.value !== 'true' && found.value !== 'false') {
      return this.fail(key, `${label} must be true or false`);
    }
    return found.value === 'true';
  }

  /** A list of short texts, each trimmed. */
  stringList(key, options = {}) {
    const { label = labelFor(key), maxItems = 10, maxLength = 100 } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    if (!Array.isArray(found.value)) return this.fail(key, `${label} must be a list`);
    if (found.value.length > maxItems) {
      return this.fail(key, `${label} can have at most ${maxItems} entries`);
    }

    const texts = [];
    found.value.forEach((entry, index) => {
      const text = typeof entry === 'string' ? entry.trim() : '';
      if (text === '' || text.length > maxLength) {
        this.fail(`${key}[${index}]`, `Each entry must be text of 1 to ${maxLength} characters`);
      } else {
        texts.push(text);
      }
    });
    return texts;
  }

  /** An object whose values are short texts, such as a product's specs. */
  stringMap(key, options = {}) {
    const { label = labelFor(key), maxEntries = 12, maxNameLength = 40, maxLength = 120 } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    if (!isPlainObject(found.value)) {
      return this.fail(key, `${label} must be an object of names and text values`);
    }
    const entries = Object.entries(found.value);
    if (entries.length > maxEntries) {
      return this.fail(key, `${label} can have at most ${maxEntries} entries`);
    }

    const pairs = [];
    for (const [rawName, rawText] of entries) {
      const name = rawName.trim();
      const text = typeof rawText === 'string' ? rawText.trim() : '';
      if (name.length > maxNameLength || !SPEC_NAME_PATTERN.test(name)) {
        this.fail(
          `${key}.${rawName}`,
          `Names can use letters, digits, spaces and hyphens, up to ${maxNameLength} characters`,
        );
      } else if (text === '' || text.length > maxLength) {
        this.fail(`${key}.${rawName}`, `The value must be text of 1 to ${maxLength} characters`);
      } else {
        pairs.push([name, text]);
      }
    }
    return Object.fromEntries(pairs);
  }

  /** A nested object. Returns a reader whose problems carry the "parent." prefix. */
  object(key, options = {}) {
    const { label = labelFor(key) } = options;
    const found = this.#find(key, label, options);
    if (!found.present) return found.value;

    if (!isPlainObject(found.value)) return this.fail(key, `${label} must be an object`);
    return new FieldReader(found.value, { path: `${this.#path}${key}.`, problems: this.problems });
  }

  /**
   * Looks a field up. `present` is false when there is nothing to check: the value
   * is missing (noted as a problem unless optional) or is an accepted "clear this".
   */
  #find(key, label, { optional = false, nullable = false }) {
    const value = this.#source[key];

    if (isBlank(value)) {
      if (nullable && value !== undefined) return { present: false, value: null };
      if (!optional) this.fail(key, `${label} is required`);
      return { present: false, value: undefined };
    }
    if (this.#fromQuery && typeof value !== 'string') {
      // ?sort=a&sort=b arrives as a list.
      this.fail(key, `${label} must be given only once`);
      return { present: false, value: undefined };
    }
    return { present: true, value };
  }
}

/** Reader for a JSON request body. Anything but a JSON object is refused at once. */
export function readBody(body) {
  if (!isPlainObject(body)) {
    throw validationError([], 'The request body must be a JSON object');
  }
  return new FieldReader(body);
}

/** Reader for a query string, where every value arrives as text. */
export function readQuery(query) {
  return new FieldReader(query, { fromQuery: true });
}
