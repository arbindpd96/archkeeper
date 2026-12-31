import type { WrittenValue } from './written.js';

/**
 * What a size token is for, by its name: space, radius, font, or nothing a hint is given for, such as a line height or
 * a breakpoint. The last part decides first, so `container.padding` is a space. A name that does not say counts as
 * space, the most common scale.
 */
export function useOfToken(name: string): string {
  if (/(?:^spac)|(?:(?:(?<!(?:letter|word|line)[-_]?)spac|gap|padding|margin|gutter)[^.]*$)/i.test(name)) {
    return 'space';
  }
  if (/radi|round|corner/i.test(name)) return 'radius';
  if (/width|height|leading|tracking|letter|border|shadow|blur|break|screen|container|icon/i.test(name)) {
    return '';
  }
  if (/shape/i.test(name)) return 'radius';
  return /font|text|typo|heading|title|caption|^type\b/i.test(name) ? 'font' : 'space';
}

// By a property of a style, the Tailwind class before a `[`, or a short prop such as `px=`, which only a style system
// has. Any other attribute, such as `gap=`, is no style. `m:` is the medium of a scale, and `p =` a constant.
function useOfProperty(property: string): string {
  if (/radius:|^rounded.*\[/i.test(property)) return 'radius';
  if (/^(?:font(?:-?size)?:|text-\[)/i.test(property)) return 'font';
  const isSpace =
    /^(?:(?:scroll-?)?(?:padding|margin).*:|(?:(?:row|column|grid)-?)?gap:|[pm](?:[xytrblse][:=]|=)|(?:[pm][xytrblse]?|gap(?:-[xy])?|space-[xy])-\[)/i;
  return isSpace.test(property) ? 'space' : '';
}

const COLORED =
  /color|background|border|outline|shadow|fill|stroke|filter|image|mask|decoration|emphasis|rule|^bg ?[:=]|^(?:bg|text|from|via|to|ring|divide|accent|caret|placeholder)-/i;

/** Whether a colour has the key of a value. */
export const isColor = (key: string): boolean => /^(?:rgb|hsl) /.test(key);

/**
 * Whether a token can stand where a value is written. A size needs a property of the token's own use. In markup, a
 * colour or duration needs a style, class or attribute that takes one: anything else may be text a visitor reads.
 */
export function fits({ key, property }: WrittenValue, token: string, isStyleSheet: boolean): boolean {
  if (/^[\d.]+(?:px|rem)$/.test(key)) {
    const use = useOfProperty(property);
    return use !== '' && use === useOfToken(token);
  }
  if (isStyleSheet || key.startsWith('font ')) return true;
  return (isColor(key) ? COLORED : /transition|animation|duration|delay/i).test(property);
}
