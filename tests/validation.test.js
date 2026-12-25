import { describe, expect, it } from 'vitest';

import { ApiError } from '../src/utils/ApiError.js';
import { escapeRegExp, labelFor, parseWholeNumber, slugify } from '../src/validation/checks.js';
import { FieldReader, readBody, readQuery } from '../src/validation/reader.js';

function problemsOf(reader) {
  return reader.problems.map(({ field, message }) => `${field}: ${message}`);
}

describe('small checks', () => {
  it('turns a field name into a label', () => {
    expect(labelFor('name')).toBe('Name');
    expect(labelFor('fullName')).toBe('Full name');
    expect(labelFor('compareAtPrice')).toBe('Compare at price');
    expect(labelFor('line1')).toBe('Line 1');
  });

  it('makes a slug from a name', () => {
    expect(slugify('Oak Planter Stand')).toBe('oak-planter-stand');
    expect(slugify('  Mini Pot (Set of 3)!  ')).toBe('mini-pot-set-of-3');
    expect(slugify('Café Crème')).toBe('cafe-creme');
    expect(slugify('!!!')).toBe('');
  });

  it('parses whole numbers only', () => {
    expect(parseWholeNumber('42')).toBe(42);
    expect(parseWholeNumber('-3')).toBe(-3);
    expect(parseWholeNumber('4.5')).toBeNaN();
    expect(parseWholeNumber('12abc')).toBeNaN();
    expect(parseWholeNumber('')).toBeNaN();
  });

  it('escapes text for use in a regular expression', () => {
    const pattern = new RegExp(escapeRegExp('a.b*(c)'));

    expect(pattern.test('a.b*(c)')).toBe(true);
    expect(pattern.test('aXbbb(c)')).toBe(false);
  });
});

describe('FieldReader', () => {
  describe('string', () => {
    it('returns the trimmed text', () => {
      const reader = new FieldReader({ city: '  Pune ' });

      expect(reader.string('city')).toBe('Pune');
      expect(reader.problems).toEqual([]);
    });

    it('reports a missing, empty or null value as required', () => {
      const reader = new FieldReader({ b: '   ', c: null });

      reader.string('a');
      reader.string('b');
      reader.string('c');

      expect(problemsOf(reader)).toEqual([
        'a: A is required',
        'b: B is required',
        'c: C is required',
      ]);
    });

    it('accepts a missing value when the field is optional', () => {
      const reader = new FieldReader({ line2: '' });

      expect(reader.string('line2', { optional: true })).toBeUndefined();
      expect(reader.string('landmark', { optional: true })).toBeUndefined();
      expect(reader.problems).toEqual([]);
    });

    it('refuses other types, so an object can never reach a database query', () => {
      const reader = new FieldReader({ email: { $ne: null }, name: 42 });

      expect(reader.string('email')).toBeUndefined();
      expect(reader.string('name')).toBeUndefined();
      expect(problemsOf(reader)).toEqual(['email: Email must be text', 'name: Name must be text']);
    });

    it('checks length and pattern, with a custom label and hint', () => {
      const reader = new FieldReader({ name: 'A', notes: 'x'.repeat(11), phone: '12345' });

      reader.string('name', { min: 2 });
      reader.string('notes', { max: 10, label: 'Delivery notes' });
      reader.string('phone', { pattern: /^\d{10}$/, hint: 'Phone must be 10 digits' });
      reader.string('phone', { pattern: /^\d{10}$/ });

      expect(problemsOf(reader)).toEqual([
        'name: Name must be at least 2 characters',
        'notes: Delivery notes must be at most 10 characters',
        'phone: Phone must be 10 digits',
        'phone: Phone is not valid',
      ]);
    });

    it('keeps surrounding spaces when trim is off', () => {
      expect(new FieldReader({ password: ' secret ' }).string('password', { trim: false })).toBe(
        ' secret ',
      );
    });

    it('returns null for null or empty text when the field is nullable', () => {
      const reader = new FieldReader({ badge: null, note: '' });

      expect(reader.string('badge', { optional: true, nullable: true })).toBeNull();
      expect(reader.string('note', { optional: true, nullable: true })).toBeNull();
      expect(reader.string('absent', { optional: true, nullable: true })).toBeUndefined();
      expect(reader.problems).toEqual([]);
    });
  });

  describe('email', () => {
    it('lower-cases a valid address', () => {
      expect(new FieldReader({ email: ' Asha@Example.COM ' }).email('email')).toBe(
        'asha@example.com',
      );
    });

    it.each(['asha', 'asha@', '@example.com', 'asha@example', 'a b@example.com'])(
      'refuses %s',
      (email) => {
        const reader = new FieldReader({ email });

        expect(reader.email('email')).toBeUndefined();
        expect(problemsOf(reader)).toEqual(['email: Enter a valid email address']);
      },
    );
  });

  describe('password', () => {
    it('accepts 8 or more characters with a letter and a digit, untrimmed', () => {
      expect(new FieldReader({ password: ' Sample@123 ' }).password('password')).toBe(
        ' Sample@123 ',
      );
    });

    it.each([
      ['Abc123', 'too short'],
      ['abcdefghij', 'no digit'],
      ['1234567890', 'no letter'],
    ])('refuses %s (%s)', (password) => {
      const reader = new FieldReader({ password });

      expect(reader.password('password')).toBeUndefined();
      expect(problemsOf(reader)).toEqual([
        'password: Password must be at least 8 characters and include a letter and a digit',
      ]);
    });

    it('refuses more than the 72 bytes bcrypt reads, and anything that is not text', () => {
      const reader = new FieldReader({ long: `a1${'x'.repeat(71)}`, number: 12345678 });

      reader.password('long');
      reader.password('number');
      reader.password('missing');

      expect(problemsOf(reader)).toEqual([
        'long: Password must be at most 72 bytes long',
        'number: Password must be text',
        'missing: Password is required',
      ]);
    });
  });

  describe('integer', () => {
    it('accepts a JSON number in range', () => {
      expect(new FieldReader({ quantity: 3 }).integer('quantity', { min: 0, max: 10 })).toBe(3);
    });

    it('refuses fractions, numeric text and out-of-range values in a body', () => {
      const reader = new FieldReader({ a: 1.5, b: '3', c: 11, d: -1, e: 2 ** 60 });

      reader.integer('a');
      reader.integer('b');
      reader.integer('c', { min: 0, max: 10 });
      reader.integer('d');
      reader.integer('e');

      expect(problemsOf(reader)).toEqual([
        'a: A must be a whole number',
        'b: B must be a whole number',
        'c: C must be between 0 and 10',
        'd: D must be 0 or more',
        'e: E must be a whole number',
      ]);
    });

    it('parses digits from a query string', () => {
      const reader = readQuery({ page: '2', limit: 'ten', minPrice: '4.5' });

      expect(reader.integer('page')).toBe(2);
      expect(reader.integer('limit')).toBeUndefined();
      expect(reader.integer('minPrice')).toBeUndefined();
      expect(problemsOf(reader)).toEqual([
        'limit: Limit must be a whole number',
        'minPrice: Min price must be a whole number',
      ]);
    });

    it('returns null for a nullable field that is cleared', () => {
      expect(
        new FieldReader({ compareAtPrice: null }).integer('compareAtPrice', {
          optional: true,
          nullable: true,
        }),
      ).toBeNull();
    });
  });

  describe('oneOf and flag', () => {
    it('accepts a listed value and names the choices otherwise', () => {
      const reader = new FieldReader({ role: 'manager', status: 'lost' });

      expect(reader.oneOf('role', ['support', 'manager'])).toBe('manager');
      expect(reader.oneOf('status', ['placed', 'packed'])).toBeUndefined();
      expect(problemsOf(reader)).toEqual(['status: Status must be one of: placed, packed']);
    });

    it('reads true and false from a query string', () => {
      const reader = readQuery({ inStock: 'true', onSale: 'false', featured: 'yes' });

      expect(reader.flag('inStock')).toBe(true);
      expect(reader.flag('onSale')).toBe(false);
      expect(reader.flag('featured')).toBeUndefined();
      expect(reader.flag('absent', { optional: true })).toBeUndefined();
      expect(problemsOf(reader)).toEqual(['featured: Featured must be true or false']);
    });

    it('refuses a query parameter that is given twice', () => {
      const reader = readQuery({ sort: ['newest', 'rating'] });

      expect(reader.oneOf('sort', ['newest', 'rating'])).toBeUndefined();
      expect(problemsOf(reader)).toEqual(['sort: Sort must be given only once']);
    });
  });

  describe('stringList', () => {
    it('returns the trimmed entries', () => {
      expect(new FieldReader({ tags: [' wood ', 'natural'] }).stringList('tags')).toEqual([
        'wood',
        'natural',
      ]);
    });

    it('points at the entry that is wrong', () => {
      const reader = new FieldReader({ tags: ['wood', 7, '', 'x'.repeat(31)] });

      expect(reader.stringList('tags', { maxLength: 30 })).toEqual(['wood']);
      expect(problemsOf(reader)).toEqual([
        'tags[1]: Each entry must be text of 1 to 30 characters',
        'tags[2]: Each entry must be text of 1 to 30 characters',
        'tags[3]: Each entry must be text of 1 to 30 characters',
      ]);
    });

    it('refuses a value that is not a list, and a list that is too long', () => {
      const reader = new FieldReader({ tags: 'wood', features: ['a', 'b', 'c'] });

      reader.stringList('tags');
      reader.stringList('features', { maxItems: 2 });

      expect(problemsOf(reader)).toEqual([
        'tags: Tags must be a list',
        'features: Features can have at most 2 entries',
      ]);
    });
  });

  describe('stringMap', () => {
    it('returns names and values trimmed', () => {
      expect(
        new FieldReader({ specs: { ' Height ': ' 40 cm ', 'Care level': 'Easy' } }).stringMap(
          'specs',
        ),
      ).toEqual({ Height: '40 cm', 'Care level': 'Easy' });
    });

    it('refuses unsafe names and values that are not text', () => {
      // Parsed like a real request body, so "__proto__" is an ordinary key here.
      const body = JSON.parse(
        '{"specs":{"a.b":"x","$where":"x","__proto__":"x","Height":40,"Width":""}}',
      );
      const reader = new FieldReader(body);

      expect(reader.stringMap('specs')).toEqual({});
      expect(reader.problems.map((problem) => problem.field)).toEqual([
        'specs.a.b',
        'specs.$where',
        'specs.__proto__',
        'specs.Height',
        'specs.Width',
      ]);
    });

    it('refuses a value that is not an object, and too many entries', () => {
      const reader = new FieldReader({ specs: ['Height'], more: { a: '1', b: '2' } });

      reader.stringMap('specs');
      reader.stringMap('more', { maxEntries: 1 });

      expect(problemsOf(reader)).toEqual([
        'specs: Specs must be an object of names and text values',
        'more: More can have at most 1 entries',
      ]);
    });
  });

  describe('object', () => {
    it('prefixes the problems of a nested object with its name', () => {
      const reader = new FieldReader({ shippingAddress: { city: '' } });

      reader.object('shippingAddress').string('city');

      expect(problemsOf(reader)).toEqual(['shippingAddress.city: City is required']);
    });

    it('refuses a value that is not an object', () => {
      const reader = new FieldReader({ shippingAddress: 'Pune', art: [] });

      expect(reader.object('shippingAddress')).toBeUndefined();
      expect(reader.object('art')).toBeUndefined();
      expect(reader.object('missing')).toBeUndefined();
      expect(problemsOf(reader)).toEqual([
        'shippingAddress: Shipping address must be an object',
        'art: Art must be an object',
        'missing: Missing is required',
      ]);
    });
  });

  describe('assertValid', () => {
    it('does nothing when no problem was noted', () => {
      expect(() => new FieldReader({}).assertValid()).not.toThrow();
    });

    it('throws a VALIDATION_ERROR whose message is the problem when there is one', () => {
      const reader = new FieldReader({});
      reader.string('name');

      expect(() => reader.assertValid()).toThrow(
        expect.objectContaining({
          status: 400,
          code: 'VALIDATION_ERROR',
          message: 'Name is required',
          details: [{ field: 'name', message: 'Name is required' }],
        }),
      );
    });

    it('uses a general message when there are several problems', () => {
      const reader = new FieldReader({});
      reader.string('name');
      reader.email('email');

      expect(() => reader.assertValid()).toThrow('Some fields are missing or not valid');
    });
  });

  it('readBody refuses anything that is not a JSON object', () => {
    for (const body of [undefined, null, 'text', 5, ['a']]) {
      expect(() => readBody(body)).toThrow(ApiError);
      expect(() => readBody(body)).toThrow('The request body must be a JSON object');
    }
    expect(readBody({ name: 'x' }).has('name')).toBe(true);
    expect(readBody({ name: null }).has('name')).toBe(true);
    expect(readBody({}).has('name')).toBe(false);
  });
});
