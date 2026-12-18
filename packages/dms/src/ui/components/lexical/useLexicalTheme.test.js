import { describe, it, expect } from 'vitest';
import { getLexicalTheme, textColorOf, withTextColor } from './useLexicalTheme';

// design_to_live_page_round_2.md P6: a Dark style that set no headings drew them black on a black band.
const theme = {
    lexical: { options: { activeStyle: 0 }, styles: [
        { name: 'default', editorShell: 'font-sans text-[#0b0b0b]', heading_h1: 'text-[3rem] uppercase text-[#0b0b0b]', heading_h2: 'text-[2rem] text-[#0b0b0b]' },
        { name: 'Dark', editorShell: 'font-sans text-[#f4f0e6]', heading_h2: 'text-[2rem] text-[#ffe600]' },
        { name: 'Plain', paragraph: 'mb-3' },
    ] },
    textSettings: { styles: [{ h3: 'text-[1.5rem] leading-tight text-[#0b0b0b]' }] },
};

describe('lexical style heading colour', () => {
    it('a style that recolours text recolours the headings it does not define', () => {
        const t = getLexicalTheme(theme, 'Dark');
        expect(t.heading_h1).toBe('text-[3rem] uppercase text-[#f4f0e6]');
        expect(t.heading_h3).toBe('text-[1.5rem] leading-tight text-[#f4f0e6]'); // from textSettings
        expect(t.heading_h2).toBe('text-[2rem] text-[#ffe600]'); // its own, untouched
    });
    it('the base style and a style with no colour of its own are unchanged', () => {
        expect(getLexicalTheme(theme, 'default').heading_h1).toBe('text-[3rem] uppercase text-[#0b0b0b]');
        expect(getLexicalTheme(theme, 'Plain').heading_h1).toBe('text-[3rem] uppercase text-[#0b0b0b]');
    });
    it('tells colours from sizes', () => {
        expect(textColorOf({ editorShell: 'text-lg text-[3rem] text-white/80' })).toBe('text-white/80');
        expect(withTextColor('text-[3rem] text-zinc-900 hover:text-red-500', 'text-white')).toBe('text-[3rem] hover:text-red-500 text-white');
    });
});
