import React, { useContext, useState } from "react";
import { ThemeContext, getComponentTheme } from "../useTheme";
import { CMSContext } from "../../patterns/page/context";
import FileInput from "../components/FileInput";
import { authedFetch } from "../../utils/authedFetch";

// Pulls the size class (max-w-* max-h-*) for a given size key from the
// active dataCard theme. Falls back to imgDefault, then to a sensible
// inline default if a theme is missing those keys entirely.
const getImgClass = (dataCardTheme, size) =>
    dataCardTheme?.[size] || dataCardTheme?.imgDefault || 'max-w-[50px] max-h-[50px]';

const useDataCardTheme = () => {
    const { theme: themeFromContext } = useContext(ThemeContext) || {};
    return getComponentTheme(themeFromContext, 'dataCard', 0) || {};
};

// Mirrors the upload protocol used by the lexical InlineImage path
// (`ui/components/lexical/editor/nodes/InlineImageComponent.tsx`).
// Returns the persistent download URL on success, null on failure.
const uploadImageFile = async (file, fileUploadInfo) => {
    if (!fileUploadInfo) return null;
    const { DAMA_HOST, pgEnv, id, directory } = fileUploadInfo;
    if (!DAMA_HOST || !pgEnv) return null;

    const formData = new FormData();
    formData.append("source_name", id || '');
    formData.append("type", "file_upload");
    formData.append("file_name", file.name);
    formData.append("file_type", file.type || "application/octet-stream");
    formData.append("description", "Card image upload");
    formData.append("directory", directory || '');
    formData.append("categories", JSON.stringify([["Uploaded File"]]));
    formData.append("file", file);

    try {
        const res = await authedFetch(
            `${DAMA_HOST}/dama-admin/${pgEnv}/file_upload`,
            { method: "POST", body: formData }
        );
        const json = await res.json();
        if (!json?.ok) return null;
        // Local storage backend returns a path relative to dms-server's own
        // origin (e.g. "/files/..."); S3 always returns an absolute URL.
        // Only the local case needs DAMA_HOST prepended.
        const dl_url = json.dl_url;
        return dl_url && dl_url.startsWith('/') ? `${DAMA_HOST}${dl_url}` : dl_url;
    } catch (err) {
        console.error('Image column upload failed:', err);
        return null;
    }
};

// `imageMargin` is intentionally not applied here — Card's CardColumnField
// already sets `marginTop` on the cell wrapper from `attr.imageMargin`, and
// `imageTopMargin` reserves matching top padding on the cards-grid wrapper
// so negative margins can overflow upward. Applying it here too would
// double the offset.
const RenderImg = ({ src, imgClass }) => (
    <img className={imgClass} src={src} alt="" draggable="false" />
);

export const ImageView = ({ value, defaultImage, imageSize }) => {
    const dataCardTheme = useDataCardTheme();
    const src = (typeof value === 'string' && value) || defaultImage;
    if (!src) return null;
    return <RenderImg src={src} imgClass={getImgClass(dataCardTheme, imageSize)} />;
};

// Edit mode. With an image set: the image plus Replace / Remove, so a value can be changed in place (a DJ
// editing their own photo has no column-header "Set Value"). Empty: the upload box, with the default image
// above it when the column has one. Class names are dataCard theme keys (card.theme.jsx `imgEdit*`).
export const ImageEdit = ({ value, onChange, defaultImage, imageSize }) => {
    const dataCardTheme = useDataCardTheme();
    const cmsCtx = useContext(CMSContext) || {};
    const { fileUploadInfo } = cmsCtx;
    const { UI = {} } = useContext(ThemeContext) || {};
    const Button = UI.Button;
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState(null);

    const current = typeof value === 'string' && value ? value : '';
    const src = current || defaultImage;
    const imgClass = getImgClass(dataCardTheme, imageSize);
    const t = (key) => dataCardTheme?.[key] || '';

    const onSelectFile = async (files) => {
        const file = files?.[0];
        if (!file) return;
        setError(null);
        setUploading(true);
        try {
            const dl_url = await uploadImageFile(file, fileUploadInfo);
            if (dl_url) onChange(dl_url);
            else setError('Upload failed');
        } finally {
            setUploading(false);
        }
    };

    const upload = (label) => (
        <FileInput
            accept="image/*"
            label={label}
            loading={uploading}
            disabled={!fileUploadInfo}
            showFileName={false}
            onChange={onSelectFile}
        />
    );

    return (
        <div className={current ? t('imgEditFilled') : t('imgEditEmpty')}>
            {src ? <RenderImg src={src} imgClass={imgClass} /> : null}
            <div className={t('imgEditActions')}>
                {upload(current ? 'Replace' : 'Upload image')}
                {current && Button ? (
                    <Button activeStyle="action" onClick={() => { setError(null); onChange(''); }} disabled={uploading}>Remove</Button>
                ) : null}
            </div>
            {!fileUploadInfo && <span className={t('imgEditHint')}>File upload not configured</span>}
            {error && <span className={t('imgEditError')}>{error}</span>}
        </div>
    );
};
