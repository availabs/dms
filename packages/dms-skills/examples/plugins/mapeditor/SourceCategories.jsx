import React from "react"

import { get } from "lodash-es"

import { MapEditorContext } from "./context"
import { SymbologyContext } from "./MapEditor"
import { ThemeContext } from "~/dms/packages/dms/src"
import { sourceCategoriesTheme } from "./SourceCategories.theme"

const useClickOutside = (node, callback) => {
  React.useEffect(() => {
    if (!node || typeof callback !== "function") return
    const handler = e => { if (!node.contains(e.target)) callback(e) }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [node, callback])
}

// A source's categories (DAMA: dama[pgEnv].sources) or a map's (owner decision 3, 2026-12-02: a map's categories
// work like a dataset's and live on the map's own DMS row, `categories`: [[category, sub, …], …]).
const useSourceCategories = ({ source, symbology = {}, entityType = 'sources' }) => {
  const [categories, _setCategories] = React.useState([]);

  const { pgEnv, falcor, app } = React.useContext(MapEditorContext);
  const symbologyCtx = React.useContext(SymbologyContext);

  const entityId = entityType === 'sources' ? source.source_id : symbology.id;

  const setCategories = React.useCallback(cats => {
    if (entityType === 'symbologies') {
      _setCategories(cats);
      // the open map's editor state too, or its next save would write the old categories back
      if (symbologyCtx?.state?.id && +symbologyCtx.state.id === +entityId) {
        symbologyCtx.setState(draft => { draft.categories = cats });
      }
      return falcor.call(["dms", "data", "edit"], [app, entityId, { categories: cats }])
        .then(() => falcor.invalidate(["dms", "data", app, "byId", entityId]));
    }
    falcor.set({
      paths: [
        ['dama', pgEnv, entityType, 'byId', entityId, 'attributes', 'categories']
      ],
      jsonGraph: {
        dama: {
          [pgEnv]: {
            [entityType]: {
              byId: {
                [entityId]: {
                  attributes : {
                    categories: JSON.stringify(cats)
                  }
                }
              }
            }
          }
        }
      }
    }).then(() => {})
  }, [pgEnv, falcor, entityId, entityType, app, symbologyCtx]);

  const entity = entityType === 'sources' ? source : symbology;

  React.useEffect(() => {
    const cats = get(entity, "categories", []);
    if (Array.isArray(cats)) {
      _setCategories(cats);
    }
    else {
      _setCategories([]);
    }
  }, [entity]);

  return [categories, setCategories];
}

const CategoryItem = ({ children, remove, indices, editing, className="" }) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon } = UI;
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };
  const doRemove = React.useCallback(e => {
    remove(...indices);
  }, [remove, indices]);
  return (
    <div className={ `${ t.categoryItem } ${ className }` }
    >
      <div className={ t.categoryItemLabel }>
        { children }
      </div>
      { !editing ? null :
        <Button onClick={ doRemove } activeStyle={ t.removeButtonStyle } title="Remove" aria-label="Remove">
          <Icon icon={ t.removeIcon } className={ t.removeIconClass }/>
        </Button>
      }
    </div>
  )
}
const Spanner = () => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI;
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };
  return (
    <Icon icon={ t.spannerIcon } className={ t.spannerIconClass }/>
  )
}
const Plus = ({ onClick }) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon } = UI;
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };
  return (
    <Button onClick={ onClick } activeStyle={ t.addButtonStyle } title="Add a subcategory" aria-label="Add a subcategory">
      <Icon icon={ t.addIcon } className={ t.addIconClass }/>
    </Button>
  )
}

const CategoryList = props => {

  const {
    categories,
    parent,
    addNewCategory,
    removeCategory,
    editingCategories: eCats,
    // stopEditing
  } = props;

  const num = categories.length;
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };

  const [editing, setEditing] = React.useState(false);
  const startEditing = React.useCallback(e => {
    e.stopPropagation();
    setEditing(true);
  }, []);
  const stopEditing = React.useCallback(e => {
    e.stopPropagation();
    setEditing(false);
  }, []);

  const doAdd = React.useCallback(cat => {
    addNewCategory(cat, parent);
    setEditing(false);
  }, [addNewCategory, parent, stopEditing]);

  return (
    <div className={ `${ t.categoryList } ${ eCats ? t.categoryListEditing : "" }`}>
      <div className={ `${ t.categoryListHeader } ${ eCats ? t.categoryListHeaderEditing : "" }` }>
        <CategoryItem className={ t.topCategoryItem }
          remove={ removeCategory }
          indices={ [parent, 0] }
          editing={ editing || eCats }
        >
          { categories[0] }
        </CategoryItem>
        { !eCats || editing ? null :
          <div className={ t.addButtonWrapper }>
            <Plus onClick={ startEditing }/>
          </div>
        }
      </div>
      <div className={ t.subcategoryList }>
        { categories.slice(1).map((cat, i) => (
            <CategoryItem key={ cat }
              className={ t.subCategoryItem }
              remove={ removeCategory }
              indices={ [parent, i + 1] }
              editing={ editing || eCats }
            >
              <span>{ cat }</span>{ i < num - 2 ? <Spanner /> : null}
            </CategoryItem>
          ))
        }
      </div>
      { !editing ? null :
        <CategoryAdder isSub
          stopEditing={ stopEditing }
          addNewCategory={ doAdd }/>
      }
    </div>
  )
}

const SourceCategories = props => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button } = UI;
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };
  const {
    editingCategories,
    stopEditingCategories: stopAll
  } = props;

  const [categories, setCategories] = useSourceCategories(props);

  const addNewCategory = React.useCallback((cat, parent = -1) => {
    if (parent === -1) {
      setCategories([
        ...categories,
        [cat]
      ]);
    }
    else {
      setCategories(
        categories.reduce((a, c, i) => {
          if (i === parent) {
            a.push([...c, cat]);
          }
          else {
            a.push(c);
          }
          return a;
        }, [])
      );
    }
  }, [categories, setCategories]);

  const removeCategory = React.useCallback((parent, child = 0) => {
    if (child === 0) {
      const newCats = [...categories];
      newCats.splice(parent, 1);
      setCategories(newCats);
    }
    else {
      const cats = categories[parent];
      cats.splice(child, 1);
      setCategories(categories);
    }
  }, [categories, setCategories]);

  return (
    <div>
      { categories?.map((cats, i) => (
          <CategoryList key={ i }
            categories={ cats }
            parent={ i }
            editingCategories={ editingCategories }
            addNewCategory={ addNewCategory }
            removeCategory={ removeCategory }/>
        ))
      }
      { !editingCategories ? null :
        <div className={ t.editorActions }>
          <CategoryAdder
            addNewCategory={ addNewCategory }/>
          <Button onClick={ stopAll }
            activeStyle={ t.stopEditingButtonStyle }
          >
            stop editing categories
          </Button>
        </div>
      }
    </div>
  )
}
export default SourceCategories;

const Input = ({ onChange, ...props }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };
  const doOnChange = React.useCallback(e => {
    onChange(e.target.value);
  }, [onChange]);
  const [ref, setRef] = React.useState(null);
  React.useEffect(() => {
    if (ref) {
      ref.focus();
    };
  }, [ref]);
  return (
    <input type="text" ref={ setRef } { ...props }
      className={ t.input }
      onChange={ doOnChange }/>
  )
}

const CategoryAdder = ({ addNewCategory, stopEditing, isSub = false }) => {
  const [cat, setCat] = React.useState("");
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...sourceCategoriesTheme, ...(theme?.mapeditor?.sourceCategories || {}) };
  const doAdd = React.useCallback(e => {
    e.stopPropagation();
    addNewCategory(cat);
    setCat("");
  }, [addNewCategory, cat]);
  const doStop = React.useCallback(e => {
    if (typeof stopEditing === "function") {
      stopEditing(e);
    }
    setCat("");
  }, [stopEditing]);
  const onKeyDown = React.useCallback(e => {
    if ((e.key === "Enter") || (e.keyCode === 13)) {
      doAdd(e);
    }
    else if ((e.key === "Escape") || (e.keyCode === 27)) {
      doStop(e);
    }
  }, [doAdd, doStop]);

  const [ref, setRef] = React.useState(null);
  useClickOutside(ref, doStop);

  return (
    <div ref={ setRef } className={ t.adder }>
      <div className={ t.adderInner }>
        <div className={ t.adderInputWrapper }>
          <Input type="text"
            value={ cat }
            onChange={ setCat }
            onKeyDown={ onKeyDown }/>
        </div>
        <div className={ t.adderHint }>
          { !cat ? `Start typing to add new ${ isSub ? "subcategory" : "category" }` :
            "Press Enter to save or Esc to cancel"
          }
        </div>
      </div>
    </div>
  )
}
