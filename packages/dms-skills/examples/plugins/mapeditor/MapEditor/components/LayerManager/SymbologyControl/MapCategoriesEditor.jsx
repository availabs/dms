import { useContext, useState } from 'react'
import { ThemeContext } from "~/dms/packages/dms/src"
import { symbologyControlTheme } from './SymbologyControl.theme'

// A map's categories (owner decision 3, 2026-12-02: they work the same way as a dataset's). Stored on the
// symbology row as a list of category paths — `[[category, subcategory, …], …]`, the shape a datasets source keeps
// and the map picker's category rail already reads. Edited here as each path's chips (remove any level), a
// "+ sub-category" field per path, and a field that adds a new top-level category. Changes go into the editor
// state and are written by save, like the name and description.
export default function MapCategoriesEditor({ categories = [], onChange, disabled }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...symbologyControlTheme, ...(theme?.mapeditor?.symbologyControl || {}) };
  const [newTop, setNewTop] = useState('');
  const [newSub, setNewSub] = useState({});
  const paths = (Array.isArray(categories) ? categories : []).filter(p => Array.isArray(p) && p.length);

  const write = next => onChange(next.filter(p => p.length));
  const removeAt = (pi, li) => write(paths.map((p, i) => i === pi ? p.slice(0, li) : p));
  const addSub = pi => {
    const v = (newSub[pi] || '').trim();
    if (!v) return;
    write(paths.map((p, i) => i === pi ? [...p, v] : p));
    setNewSub({ ...newSub, [pi]: '' });
  };
  const addTop = () => {
    const v = newTop.trim();
    if (!v || paths.some(p => p[0] === v)) return;
    write([...paths, [v]]);
    setNewTop('');
  };

  return (
    <div className={t.categoriesBox}>
      {paths.map((path, pi) => (
        <div key={pi} className={t.categoryPath}>
          {path.map((name, li) => (
            <span key={li} className={li === 0 ? t.categoryTag : t.categoryTagSub}>
              {name}
              {!disabled && (
                <button type='button' title={li === 0 ? 'Remove this category' : 'Remove this sub-category'} onClick={() => removeAt(pi, li)} className={t.categoryTagRemove}>
                  <Icon icon='XMark' className={t.categoryTagRemoveIcon} />
                </button>
              )}
            </span>
          ))}
          {!disabled && (
            <input
              className={t.categorySubInput}
              placeholder='+ sub-category'
              value={newSub[pi] || ''}
              onChange={e => setNewSub({ ...newSub, [pi]: e.target.value })}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addSub(pi); } }}
            />
          )}
        </div>
      ))}
      {!paths.length && <p className={t.categoriesEmpty}>No categories yet.</p>}
      {!disabled && (
        <input
          className={t.categoryNewInput}
          placeholder='new category — enter to add'
          value={newTop}
          onChange={e => setNewTop(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTop(); } }}
        />
      )}
    </div>
  );
}
