/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */
/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {
    DOMConversionMap,
    DOMConversionOutput,
    DOMExportOutput,
    EditorConfig,
    LexicalEditor,
    // LexicalNode,
    NodeKey,
    SerializedEditor,
    SerializedLexicalNode,
    Spread,
} from 'lexical';

import {$applyNodeReplacement, createEditor, DecoratorNode} from 'lexical';
import * as React from 'react';
import {Suspense} from 'react';

const InlineImageComponent = React.lazy(() => import('./InlineImageComponent'));

export type Position = 'left' | 'right' | 'full';

export interface InlineImagePayload {
    altText: string;
    caption?: LexicalEditor;
    height?: number;
    key?: NodeKey;
    showCaption?: boolean;
    src: string;
    width?: number;
    position?: Position;
    fileUploadInfo?: object | null,
    fileName?: string
}

export interface UpdateInlineImagePayload {
    altText?: string;
    showCaption?: boolean;
    position?: Position;
}

function convertInlineImageElement(domNode: Node): null | DOMConversionOutput {
    if (domNode instanceof HTMLImageElement) {
        const {alt: altText, src, width, height} = domNode;
        const node = $createInlineImageNode({altText, height, src, width});
        return {node};
    }
    return null;
}

export type SerializedInlineImageNode = Spread<
    {
        altText: string;
        caption: SerializedEditor;
        height?: number;
        showCaption: boolean;
        src: string;
        width?: number;
        position?: Position;
        fileUploadInfo?: object | null;
        fileName?: string
    },
    SerializedLexicalNode
>;

export class InlineImageNode extends DecoratorNode<JSX.Element> {
    __src: string;
    __altText: string;
    __width: 'inherit' | number;
    __height: 'inherit' | number;
    __showCaption: boolean;
    __caption: LexicalEditor;
    __position: Position;
    __fileUploadInfo: object | null;
    __fileName: string

    static getType(): string {
        return 'image';
    }

    static clone(node: InlineImageNode): InlineImageNode {
        return new InlineImageNode(
            node.__src,
            node.__altText,
            node.__position,
            node.__width,
            node.__height,
            node.__showCaption,
            node.__caption,
            node.__key,
            node.__fileUploadInfo,
            node.__fileName
        );
    }

    static importJSON(
        serializedNode: SerializedInlineImageNode,
    ): InlineImageNode {
        const {
            altText,
            height, width,
            caption, showCaption,
            src, 
            position = 'full',
            fileUploadInfo,
            fileName
        } = serializedNode;
        const node = $createInlineImageNode({
            altText,
            height,
            position,
            showCaption,
            src,
            width,
            fileUploadInfo,
            fileName
        });
        const nestedEditor = node.__caption;
        const editorState = nestedEditor.parseEditorState(caption.editorState);
        if (!editorState.isEmpty()) {
            nestedEditor.setEditorState(editorState);
        }
        return node;
    }

    static importDOM(): DOMConversionMap | null {
        return {
            img: (node: Node) => ({
                conversion: convertInlineImageElement,
                priority: 0,
            }),
        };
    }

    constructor(
        src: string,
        altText: string,
        position: Position,
        width?: 'inherit' | number,
        height?: 'inherit' | number,
        showCaption?: boolean,
        caption?: LexicalEditor,
        key?: NodeKey,
        fileUploadInfo?: object | null,
        fileName?: string
    ) {
        super(key);

// console.log("InlineImageNode::constructor::fileName", fileName)

        this.__src = src;
        this.__altText = altText;
        this.__width = width || 'inherit';
        this.__height = height || 'inherit';
        this.__showCaption = showCaption || false;
        this.__caption = caption || createEditor();
        this.__position = position;
        this.__fileUploadInfo = fileUploadInfo ? { ...fileUploadInfo } : null;
        this.__fileName = fileName;
    }

    exportDOM(editor?: LexicalEditor): DOMExportOutput {
        const element = document.createElement('img');
        element.setAttribute('src', this.__src);
        element.setAttribute('alt', this.__altText);
        // Use inline styles to match the live editor's LazyImage rendering.
        // HTML attributes (width="300") can be overridden by CSS, inline styles cannot.
        element.style.display = 'block';
        if (this.__width !== 'inherit') {
            element.style.width = `${this.__width}px`;
        }
        if (this.__height !== 'inherit') {
            element.style.height = `${this.__height}px`;
        }
        return {element};
    }

    exportJSON(): SerializedInlineImageNode {
        return {
            altText: this.getAltText(),
            caption: this.__caption.toJSON(),
            height: this.__height === 'inherit' ? 0 : this.__height,
            position: this.__position,
            showCaption: this.__showCaption,
            src: this.getSrc(),
            type: 'image',
            version: 1,
            width: this.__width === 'inherit' ? 0 : this.__width,
            fileUploadInfo: this.__fileUploadInfo,
            fileName: this.__fileName
        };
    }

    getSrc(): string {
        return this.__src;
    }

    getAltText(): string {
        return this.__altText;
    }

    setAltText(altText: string): void {
        const writable = this.getWritable();
        writable.__altText = altText;
    }

    setWidthAndHeight(
        width: 'inherit' | number,
        height: 'inherit' | number,
    ): void {
        const writable = this.getWritable();
        writable.__width = width;
        writable.__height = height;
    }

    getShowCaption(): boolean {
        return this.__showCaption;
    }

    setShowCaption(showCaption: boolean): void {
        const writable = this.getWritable();
        writable.__showCaption = showCaption;
    }

    getPosition(): Position {
        return this.__position;
    }

    setPosition(position: Position): void {
        const writable = this.getWritable();
        writable.__position = position;
    }

    update(payload: UpdateInlineImagePayload): void {
        //console.log('updating payload', payload)
        const writable = this.getWritable();
        const {altText, showCaption, position} = payload;
        if (altText !== undefined) {
            writable.__altText = altText;
        }
        if (showCaption !== undefined) {
            writable.__showCaption = showCaption;
        }
        if (position !== undefined) {
            writable.__position = position;
        }
    }

    // View

    createDOM(config: EditorConfig): HTMLElement {
        const span = document.createElement('span');
        const className = `${config.theme.inlineImage} position-${this.__position}`;
        if (className !== undefined) {
            span.className = className;
        }
        span.style.lineHeight = '0';
        span.style.display = 'inline-block';
        span.style.verticalAlign = 'bottom';
        // Pin the decorator span: @lexical/react portals `decorate()` output (the
        // image wrapper AND its resize squares) INTO this span, so the squares'
        // `absolute` offsets (±6px, 48%) resolve against its nearest POSITIONED
        // ancestor. Without this they anchor to the paragraph (m-0 relative) and
        // neither sit on the image's corners nor track it mid-drag (#110). Upstream
        // pins the same span in playground CSS (`.editor-shell span.editor-image`);
        // this port has no such stylesheet, so pin it here, theme-independently.
        span.style.position = 'relative';
        return span;
    }

    updateDOM(
        prevNode: InlineImageNode,
        dom: HTMLElement,
        config: EditorConfig,
    ): false {
        const position = this.__position;
        if (position !== prevNode.__position) {
            const className = `${config.theme.inlineImage} position-${position}`;
            if (className !== undefined) {
                dom.className = className;
            }
        }
        return false;
    }

    decorate(): JSX.Element {
        return (
            <Suspense fallback={null}>
                <InlineImageComponent
                    src={this.__src}
                    altText={this.__altText}
                    width={this.__width}
                    height={this.__height}
                    nodeKey={this.getKey()}
                    showCaption={this.__showCaption}
                    caption={this.__caption}
                    position={this.__position}
                    fileUploadInfo={ this.__fileUploadInfo }
                    fileName={ this.__fileName }
                />
            </Suspense>
        );
    }
}

export function $createInlineImageNode({
                                           altText,
                                           position,
                                           height,
                                           src,
                                           width,
                                           showCaption,
                                           caption,
                                           key,
                                           fileUploadInfo,
                                           fileName
                                       }: InlineImagePayload): InlineImageNode {

// console.log("$createInlineImageNode::fileUploadInfo", fileUploadInfo);

    return $applyNodeReplacement(
        new InlineImageNode(
            src,
            altText,
            position,
            width,
            height,
            showCaption,
            caption,
            key,
            fileUploadInfo,
            fileName
        ),
    );
}

export function $isInlineImageNode(
    node: LexicalNode | null | undefined,
): node is InlineImageNode {
    return node instanceof InlineImageNode;
}
