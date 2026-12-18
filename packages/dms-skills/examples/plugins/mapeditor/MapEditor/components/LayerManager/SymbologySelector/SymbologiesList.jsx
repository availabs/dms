import React, { useEffect, useState, useMemo } from 'react'
import SourcesLayout from "../../../../SourceLayout";
import { MapEditorContext } from "../../../../context"
import { get } from 'lodash-es'
import { getAttributes } from "../../../../attributes";

import SourceCategories from "../../../../SourceCategories";
import { SymbologyContext } from '../../../';
import { ThemeContext } from "~/dms/packages/dms/src"
import { symbologySelectorTheme } from './SymbologySelector.theme';
import { catColor } from "~/dms/packages/dms/src/patterns/datasets/utils/categoryColors";
import blankThumbnail from "../../../../assets/map-thumbnail-blank.svg";

const SourceThumb = ({ symbology, selectedSymbologyId, setSelectedSymbologyId, cat1, setCat1, isCurrent }) => {
  const isActiveSymbology = selectedSymbologyId === symbology.id;
  const symCats = Array.isArray(symbology?.categories) ? symbology?.categories : []
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...symbologySelectorTheme, ...(theme?.mapeditor?.symbologySelector || {}) };
  const layers = symbology?.symbology?.layers;
  const layerCount = layers && typeof layers === 'object' ? Object.keys(layers).length : null;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={isActiveSymbology}
      className={`${t.symbologyCard} ${isActiveSymbology ? t.symbologyCardActive : t.symbologyCardInactive}`}
      onClick={() => {
        if (isActiveSymbology) {
          setSelectedSymbologyId(null);
        } else {
          setSelectedSymbologyId((symbology.id || symbology.symbology_id));
        }
      }}
    >
      {/* the map's thumbnail (captured on save), or the default blank image (owner decision 1) */}
      <span className={t.symbologyThumb}>
        <img src={symbology.thumbnail || blankThumbnail} alt='' loading='lazy' className={symbology.thumbnail ? t.symbologyThumbImage : t.symbologyThumbBlankImage} />
      </span>
      <span className={t.symbologyMain}>
        <span className={isActiveSymbology ? t.symbologyNameActive : t.symbologyName}>{symbology.name}</span>
        <span className={t.symbologyMeta}>
          {layerCount === null ? null : (
            <span className={t.symbologyLayerCount}>
              {layerCount} {layerCount === 1 ? 'layer' : 'layers'}
            </span>
          )}
          {symCats
            .map(cat => (typeof cat === 'string' ? [cat] : cat).map((s, i) => {
              const isActiveCat = s === cat1;
              return (
                <span
                  key={`${s}_${i}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isActiveCat) {
                      setCat1("")
                    }
                    else {
                      setCat1(s)
                    }
                  }}
                  className={`${i === 0 ? t.categoryChip : t.subCategoryChip} ${isActiveCat ? t.categoryChipActive : t.categoryChipDefault}`}
                >
                  {i === 0 && <span className={t.categoryChipDot} style={{ backgroundColor: catColor(s, t.categorySwatches) }}/>}
                  {s}
                </span>
            )}))
          }
        </span>
        {symbology.description ? (
          <span className={t.symbologyDescription}>
            {symbology.description}
          </span>
        ) : null}
      </span>
      {isCurrent && (
        <span className={t.symbologyAside}>
          <span className={t.currentMarker}>{t.currentMarkerLabel}</span>
        </span>
      )}
    </div>
  );
};


export const SymbologiesList = ({selectedSymbologyId, setSelectedSymbologyId}) => {
  const { falcorCache, pgEnv, baseUrl } = React.useContext(MapEditorContext);
  const { symbologies, params } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon, Input } = UI;
  const t = { ...symbologySelectorTheme, ...(theme?.mapeditor?.symbologySelector || {}) };

  const isListAll = window.location.pathname.replace(`${baseUrl}/`, '')?.split('/')?.[0] === 'listall';
  const [layerSearch, setLayerSearch] = useState("");
  const [cat1, setCat1] = useState();
  const [cat2, setCat2] = useState();
  const [sort, setSort] = useState('asc');
  const sourceDataCat = 'Unknown';

// console.log("SymbologiesList::symbologies", symbologies);

  const categories = [...new Set(
    symbologies
        .filter(symbology => {
          const symCats = Array.isArray(symbology?.categories) ? symbology?.categories : []//JSON.parse(symbology?.categories)
          //console.log('symbology ', symbology.categories,) 
          
          return isListAll || (!isListAll && !symCats?.find(cat => cat.includes(sourceDataCat)))
        })
        .reduce((acc, s) => {
          let cats = Array.isArray(s?.categories) ?  s.categories : []
          return [...acc, ...(cats.map(s1 => s1[0]) || [])]
        }, []))
  ].sort()

  const categoriesCount = categories.reduce((acc, cat) => {
    acc[cat] = symbologies.filter(source => {
      return source.categories?.find(category => category.includes(cat))
    })?.length
    return acc;
  }, {})

  const selectedSymbology = useMemo(() => {
    return symbologies.find(symb => symb.symbology_id === selectedSymbologyId) ?? {}
  }, [pgEnv, falcorCache, selectedSymbologyId]);

  const visibleCategories = (categories || [])
    .filter(cat => cat !== sourceDataCat)
    .sort((a,b) => a.localeCompare(b));

  const visibleSymbologies = symbologies
    .filter(source => {
      const symCats = Array.isArray(source?.categories) ? source?.categories : []//JSON.parse(symbology?.categories)

      return isListAll || (!isListAll && !symCats?.find(cat => cat.includes(sourceDataCat)))
    })
    .filter(source => {
      let output = true;
      if (cat1) {
        output = false;
        (get(source, "categories", []) || [])
            .forEach(site => {
              if (site[0] === cat1 && (!cat2 || site[1] === cat2)) {
                output = true;
              }
            });
      }
      return output;
    })
    .filter(source => {
      const symCats = Array.isArray(source?.categories) ? source?.categories : []
      let searchTerm = (source.name + " " + (symCats || [])
          .reduce((out,cat) => {
            out += Array.isArray(cat) ? cat.join(' ') : typeof cat === 'string' ? cat : '';
            return out
          },'')) //get(source, "categories[0]", []).join(" "));
      return !layerSearch.length > 2 || searchTerm.toLowerCase().includes(layerSearch.toLowerCase());
    })
    .sort((a,b) => {
      const m = sort === 'asc' ? 1 : -1;
      return m * a.name?.localeCompare(b.name)
    });

  return (
    <SourcesLayout baseUrl={baseUrl} isListAll={isListAll} hideBreadcrumbs={true}>
      <div className={t.searchBar}>
        <label className={t.searchField}>
          <Icon icon={t.searchIcon} className={t.searchIconClass}/>
          <Input
            activeStyle={t.searchInputStyle}
            placeholder="search maps"
            value={layerSearch}
            onChange={(e) => setLayerSearch(e.target.value)}
          />
        </label>
        <span className={t.sortSegments} role="group" aria-label="Sort by name">
          <Button activeStyle={sort === 'asc' ? t.sortSegmentOnStyle : t.sortSegmentStyle} onClick={() => setSort('asc')}>
            {t.sortAscLabel}
          </Button>
          <Button activeStyle={sort === 'desc' ? t.sortSegmentOnStyle : t.sortSegmentStyle} onClick={() => setSort('desc')}>
            {t.sortDescLabel}
          </Button>
        </span>
        <Button
          activeStyle={t.actionButtonStyle}
          title={isListAll ? 'View Key Sources' : 'View All Sources'}
          aria-label={isListAll ? 'View Key Sources' : 'View All Sources'}
          onClick={() => {
            setCat1("")
            setLayerSearch("")
          }}
        >
          <Icon icon={isListAll ? t.listAllIcon : t.listKeyIcon} className={t.actionIconClass}/>
        </Button>
      </div>
      <p className={t.countLine}>
        {visibleSymbologies.length} {visibleSymbologies.length === 1 ? 'map' : 'maps'}{cat1 ? ` · ${cat1}` : ''}
      </p>
      <div className={visibleCategories.length || selectedSymbologyId ? t.body : t.bodyNoRail}>
        {visibleCategories.length || selectedSymbologyId ? <div className={t.categoryColumn}>
          {selectedSymbologyId ? (
            <div className={t.categoryEditor}>
              <SourceCategories
                symbology={selectedSymbology}
                editingCategories={!!selectedSymbologyId}
                entityType={'symbologies'}
              />
            </div>
          ) : null}
          {visibleCategories.map(cat => (
              <div
                  key={cat}
                  role="button"
                  tabIndex={0}
                  aria-pressed={cat1 === cat || cat2 === cat}
                  className={`${cat1 === cat || cat2 === cat ? t.categoryRowActive : t.categoryRowInactive} ${t.categoryRow}`}
                  onClick={() => {
                    if (cat === cat1) {
                      setCat1("")
                    }
                    else {
                      setCat1(cat)
                    }
                  }}
              >
                <span className={t.categoryDot} style={{ backgroundColor: catColor(cat, t.categorySwatches) }}/>
                <span className={t.categoryName}>{cat}</span>
                <span className={t.categoryCount}>
                  {categoriesCount[cat]}
                </span>
              </div>
          ))
          }
        </div> : null}
        <div className={t.symbologiesColumn}>
          {!visibleSymbologies.length ? (
            <div className={t.emptyState}>
              <Icon icon={t.emptyIcon} className={t.emptyIconClass}/>
              <p className={t.emptyTitle}>No maps match</p>
              <p className={t.emptyText}>Try another search or category.</p>
            </div>
          ) : null}
          {
            visibleSymbologies.map((s, i) => (
              <SourceThumb
                cat1={cat1}
                setCat1={setCat1}
                key={i}
                symbology={s}
                baseUrl={baseUrl}
                selectedSymbologyId={selectedSymbologyId}
                setSelectedSymbologyId={setSelectedSymbologyId}
                isCurrent={params?.id != null && +(s.id || s.symbology_id) === +params.id}
              />
            ))
          }
        </div>
      </div>
    </SourcesLayout>
  )
}
