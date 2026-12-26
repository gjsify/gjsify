// WebGLContextBase — composition root for the GJS WebGL implementation.
// Reference: refs/headless-gl/src/javascript/webgl-rendering-context.js,
//            refs/webgl/specs/latest/1.0/, refs/webgl/specs/latest/2.0/
// Reimplemented for GJS using @girs/gwebgl-0.1 (libgwebgl Vala bindings).
//
// This class owns the fields, abstract members, constructor, `_init` /
// `_initGLConstants` and the helpers every split module needs; the WebGL methods
// themselves live in `./context/*.ts` and attach through TypeScript declaration merging
// plus prototype assignment. Purely organisational — each one is still a regular method
// on `WebGLContextBase.prototype`.

import '@girs/gdkpixbuf-2.0';

import * as bits from 'bit-twiddle';
import type Gwebgl from '@girs/gwebgl-0.1';
import { openNativeLibrary } from '@gjsify/utils/core';
import { WebGLContextAttributes } from './webgl-context-attributes.js';
import type { HTMLCanvasElement } from './html-canvas-element.js';
import { flag } from './utils.js';
import {
    IDENTITY_SWIZZLE,
    TEXTURE_SWIZZLE_PNAMES,
    coreStorageForLegacyFormat,
    isLegacyFormat,
    textureParameterTarget,
    type LegacyFormatStorage,
    type Swizzle,
} from './context/texture-management/legacy-formats.js';

import { getOESElementIndexUint } from './extensions/oes-element-index-unit.js';
import { getOESStandardDerivatives } from './extensions/oes-standard-derivatives.js';
import { getOESTextureFloat } from './extensions/oes-texture-float.js';
import { getOESTextureFloatLinear } from './extensions/oes-texture-float-linear.js';
import { getSTACKGLDestroyContext } from './extensions/stackgl-destroy-context.js';
import { getSTACKGLResizeDrawingBuffer } from './extensions/stackgl-resize-drawing-buffer.js';
import { getEXTBlendMinMax } from './extensions/ext-blend-minmax.js';
import { getEXTColorBufferFloat } from './extensions/ext-color-buffer-float.js';
import { getEXTColorBufferHalfFloat } from './extensions/ext-color-buffer-half-float.js';
import { getEXTTextureFilterAnisotropic } from './extensions/ext-texture-filter-anisotropic.js';
import { getOESTextureHalfFloat } from './extensions/oes-texture-half-float.js';
import { getWEBGLDebugRendererInfo } from './extensions/webgl-debug-renderer-info.js';

import type { WebGLBuffer } from './webgl-buffer.js';
import type { WebGLDrawingBufferWrapper } from './webgl-drawing-buffer-wrapper.js';
import type { WebGLFramebuffer } from './webgl-framebuffer.js';
import type { WebGLProgram } from './webgl-program.js';
import type { WebGLRenderbuffer } from './webgl-renderbuffer.js';
import type { WebGLShader } from './webgl-shader.js';
import type { WebGLTexture } from './webgl-texture.js';
import { WebGLTextureUnit } from './webgl-texture-unit.js';
import { WebGLVertexArrayObjectState, WebGLVertexArrayGlobalState } from './webgl-vertex-attribute.js';

import type { ExtensionFactory, WebGLConstants } from './types/index.js';
import { warnNotImplemented } from '@gjsify/utils';

const VERSION = '0.0.1';

let CONTEXT_COUNTER = 0;

const availableExtensions: Record<string, ExtensionFactory> = {
    oes_element_index_uint: getOESElementIndexUint,
    oes_texture_float: getOESTextureFloat,
    oes_texture_float_linear: getOESTextureFloatLinear,
    oes_standard_derivatives: getOESStandardDerivatives,
    stackgl_destroy_context: getSTACKGLDestroyContext,
    stackgl_resize_drawingbuffer: getSTACKGLResizeDrawingBuffer,
    ext_blend_minmax: getEXTBlendMinMax,
    ext_color_buffer_float: getEXTColorBufferFloat,
    ext_color_buffer_half_float: getEXTColorBufferHalfFloat,
    ext_texture_filter_anisotropic: getEXTTextureFilterAnisotropic,
    oes_texture_half_float: getOESTextureHalfFloat,
    webgl_debug_renderer_info: getWEBGLDebugRendererInfo,
};

/** `GL_VENDOR` / `GL_RENDERER` — the pnames `glGetString` answers unmasked. */
const GL_VENDOR = 0x1f00;
const GL_RENDERER = 0x1f01;

/** `WEBGL_debug_renderer_info` pnames, accepted by `getParameter`. */
const UNMASKED_VENDOR_WEBGL = 0x9245;
const UNMASKED_RENDERER_WEBGL = 0x9246;

/**
 * Per-extension structural type. Each extension is a concrete class instance
 * created by an `ExtensionFactory`, with its own heterogenous GL constants and
 * methods. We track them as plain `object` here and structurally narrow at the
 * access site (e.g. `(ext as { COLOR_ATTACHMENT0_WEBGL: GLenum })`).
 */
type WebGLExtensionLike = object;

// oxlint-disable-next-line no-unsafe-declaration-merging -- intentional: merges the GL enum constants into the class
export interface WebGLContextBase extends WebGLConstants {}

let _gwebglOpened = false;

/**
 * Open libgwebgl before the first `Gwebgl` class is constructed — once, beside
 * the typelib the `gi://Gwebgl` import found. A shell that stripped the
 * library-path variable (SIP's `/bin/sh` drops every `DYLD_*`) otherwise leaves
 * the typelib without its library, and a missing dependency (libepoxy, say)
 * surfaces as the nameless "Unsupported type void" instead of naming itself.
 * Lazy rather than at import: importing the module must not need a GL stack.
 */
function openGwebgl(): void {
    if (_gwebglOpened) return;
    const error = openNativeLibrary('Gwebgl');
    if (error) throw error;
    _gwebglOpened = true;
}

export abstract class WebGLContextBase {
    canvas: HTMLCanvasElement;

    /**
     * The color space used for the WebGL drawing buffer.
     *
     * Per the WebGL spec the default is `'srgb'`. Honouring `'display-p3'`
     * end-to-end requires per-context surface-format selection through Cairo/GTK
     * GL output; GTK 4 does not expose a per-surface color-space API today, so
     * this field is a best-effort JS-side stub: the getter/setter work correctly
     * (a value assigned here is readable back), but the GTK GL surface always
     * renders in the display's native color space regardless of this setting.
     * Consumers that only use `'srgb'` (the overwhelming majority) are correct.
     *
     * @see https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/drawingBufferColorSpace
     */
    drawingBufferColorSpace: PredefinedColorSpace = 'srgb';

    unpackColorSpace: PredefinedColorSpace = 'srgb';

    readonly RGBA8 = 0x8058 as const;

    get drawingBufferHeight(): number {
        return this.canvas.height || 0;
    }

    get drawingBufferWidth(): number {
        return this.canvas.width || 0;
    }

    DEFAULT_ATTACHMENTS: number[] = [];

    DEFAULT_COLOR_ATTACHMENTS: number[] = [];

    _ = 0;

    abstract get _gl(): Gwebgl.WebGLRenderingContextBase;

    _contextAttributes: WebGLContextAttributes;

    /**
     * Map of active GL extension instances. Keys are lowercase extension names
     * (e.g. `oes_texture_float`); values are returned by the `ExtensionFactory`
     * for that name. Each extension has its own surface area, so we keep this
     * loose-typed but no longer `any`.
     */
    _extensions: Record<string, WebGLExtensionLike> = {};
    _programs: Record<number, WebGLProgram> = {};
    _shaders: Record<number, WebGLShader> = {};
    _textures: Record<number, WebGLTexture> = {};
    _framebuffers: Record<number, WebGLFramebuffer> = {};
    _renderbuffers: Record<number, WebGLRenderbuffer> = {};
    _buffers: Record<number, WebGLBuffer> = {};

    _activeProgram: WebGLProgram | null = null;
    _activeFramebuffer: WebGLFramebuffer | null = null;
    _activeRenderbuffer: WebGLRenderbuffer | null = null;
    _checkStencil = false;
    _stencilState = true;

    _activeTextureUnit = 0;
    _errorStack: GLenum[] = [];
    _defaultVertexObjectState: WebGLVertexArrayObjectState;
    _vertexObjectState: WebGLVertexArrayObjectState;

    // Vertex array attributes that are not in vertex array objects.
    _vertexGlobalState: WebGLVertexArrayGlobalState;

    // Store limits
    _maxTextureSize = 0;
    _maxTextureLevel = 0;
    _maxCubeMapSize = 0;
    _maxCubeMapLevel = 0;
    _maxRenderbufferSize = 0;

    // Unpack alignment
    _unpackAlignment = 4;
    _packAlignment = 4;
    _unpackFlipY = false;
    _unpackPremultAlpha = false;

    /** `GENERATE_MIPMAP_HINT`, kept in JS because a core profile has no such state; see `hint`. */
    _generateMipmapHint: GLenum = 0x1100; /* DONT_CARE */

    // Viewport and scissor — tracked in JS to avoid crashing native getParameterx for array returns
    _viewport: Int32Array = new Int32Array([0, 0, 0, 0]);
    _scissorBox: Int32Array = new Int32Array([0, 0, 0, 0]);

    // GtkGLArea's own FBO — never FBO 0. Captured in `_init()`; see there.
    _gtkFboId = 0;

    _textureUnits: WebGLTextureUnit[] = [];
    _drawingBuffer: WebGLDrawingBufferWrapper | null = null;

    protected constructor(
        canvas: HTMLCanvasElement | null,
        options: Partial<Gwebgl.WebGLRenderingContext.ConstructorProps> & WebGLContextAttributes = {} as never,
    ) {
        openGwebgl();
        this.canvas = canvas;

        this._contextAttributes = new WebGLContextAttributes(
            flag(options, 'alpha', true),
            flag(options, 'depth', true),
            flag(options, 'stencil', false),
            false, // flag(options, 'antialias', true),
            flag(options, 'premultipliedAlpha', true),
            flag(options, 'preserveDrawingBuffer', false),
            flag(options, 'preferLowPowerToHighPerformance', false),
            flag(options, 'failIfMajorPerformanceCaveat', false),
        );

        // premultipliedAlpha means nothing without alpha.
        this._contextAttributes.premultipliedAlpha =
            this._contextAttributes.premultipliedAlpha && this._contextAttributes.alpha;
    }

    /**
     * What the native object is built with: the area's own GL context, which every
     * native call then makes current first. An area that is not realized has none.
     */
    protected _nativeProps(): Partial<Gwebgl.WebGLRenderingContextBase.ConstructorProps> {
        // The pinned `@girs/gwebgl-0.1` does not know the property yet.
        const props: object = { gl_context: this.canvas?.getGlArea().get_context() ?? null };
        return props;
    }

    /**
     * Must be called by subclass constructors AFTER setting up the native GL object
     * so that `this._gl` is available for GL-dependent initialization.
     */
    protected _init(): void {
        // Capture GTK's FBO ID before any rebinding. At this point GtkGLArea's render
        // signal has already bound its own FBO (never FBO 0). We need this ID so that
        // bindFramebuffer(target, null) restores the right FBO instead of binding 0.
        // 0x8CA6 = GL_DRAW_FRAMEBUFFER_BINDING / GL_FRAMEBUFFER_BINDING (same enum value).
        const gtkFboVariant = this._gl.getParameterx(0x8ca6);
        this._gtkFboId = (gtkFboVariant?.deepUnpack() as number) | 0;

        this._initGLConstants();

        this.DEFAULT_ATTACHMENTS = [
            this.COLOR_ATTACHMENT0,
            this.DEPTH_ATTACHMENT,
            this.STENCIL_ATTACHMENT,
            this.DEPTH_STENCIL_ATTACHMENT,
        ];

        this.DEFAULT_COLOR_ATTACHMENTS = [this.COLOR_ATTACHMENT0];

        const width = this.drawingBufferWidth || 0;
        const height = this.drawingBufferHeight || 0;

        this._ = CONTEXT_COUNTER++;

        const numTextures = this.getParameter(this.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number;
        this._textureUnits = Array.from({ length: numTextures });
        for (let i = 0; i < numTextures; ++i) {
            this._textureUnits[i] = new WebGLTextureUnit(this, i);
        }

        this.activeTexture(this.TEXTURE0);

        // Vertex array attributes that are in vertex array objects.
        this._defaultVertexObjectState = new WebGLVertexArrayObjectState(this);
        this._vertexObjectState = this._defaultVertexObjectState;

        // Vertex array attributes that are not in vertex array objects.
        this._vertexGlobalState = new WebGLVertexArrayGlobalState(this);

        // Store limits
        this._maxTextureSize = this.getParameter(this.MAX_TEXTURE_SIZE) as number;
        this._maxTextureLevel = bits.log2(bits.nextPow2(this._maxTextureSize));
        this._maxCubeMapSize = this.getParameter(this.MAX_CUBE_MAP_TEXTURE_SIZE) as number;
        this._maxCubeMapLevel = bits.log2(bits.nextPow2(this._maxCubeMapSize));
        this._maxRenderbufferSize = this.getParameter(this.MAX_RENDERBUFFER_SIZE) as number;

        // Unpack alignment
        this._unpackAlignment = 4;
        this._packAlignment = 4;
        this._unpackFlipY = false;
        this._unpackPremultAlpha = false;

        // Headless-gl-style drawing-buffer pre-allocation is intentionally not
        // wired up because GtkGLArea owns the underlying surface. Re-enable
        // `_allocateDrawingBuffer(width, height)` only if/when we add a non-GTK
        // output path. Tracked in status/open-todos/README.md under WebGL Workstream D:
        // optional headless drawing-buffer pre-allocation.

        this.bindBuffer(this.ARRAY_BUFFER, null);
        this.bindBuffer(this.ELEMENT_ARRAY_BUFFER, null);
        this.bindFramebuffer(this.FRAMEBUFFER, null);
        this.bindRenderbuffer(this.RENDERBUFFER, null);

        this.viewport(0, 0, width, height);
        this.scissor(0, 0, width, height);

        this.clearDepth(1);
        this.clearColor(0, 0, 0, 0);
        this.clearStencil(0);
        this.clear(this.COLOR_BUFFER_BIT | this.DEPTH_BUFFER_BIT | this.STENCIL_BUFFER_BIT);

        // Enforce WebGL spec initial state that GtkGLArea (with has_depth_buffer=true)
        // may override during context setup.
        this.disable(this.DEPTH_TEST);
        this.disable(this.STENCIL_TEST);
        this.disable(this.BLEND);
        this.disable(this.CULL_FACE);
        this.disable(this.POLYGON_OFFSET_FILL);
        this.disable(this.SCISSOR_TEST);
        this._gl.colorMask(true, true, true, true);
    }

    _initGLConstants(): void {
        const hash = this._gl.get_webgl_constants();
        for (const [k, v] of Object.entries(hash)) {
            Object.defineProperty(this, k, { value: v });
        }
    }

    _getGlslVersion(es: boolean): string {
        return this._getGlsl1Version(es);
    }

    /**
     * The `#version` a GLSL ES 1.00-SHAPED shader must carry — the dialect with
     * `attribute`, `varying` and `gl_FragColor`. Deliberately NOT overridden by
     * the WebGL2 context: such a source stays GLSL1 wherever it appears.
     *
     * On a desktop context the answer used to be an unconditional `'120'`, and
     * desktop GLSL 1.20 is a COMPATIBILITY-profile dialect. A core profile
     * rejects the directive outright — `version '120' is not supported`, then
     * `#version required and missing`, then a syntax error on the first
     * `varying` — so every versionless shader died on macOS, which is the one
     * platform that gets a core profile. Measured on the
     * `three-postprocessing-pixel` showcase: its fourteen GLSL ES 3.00 shaders
     * compiled and its two versionless ones did not, leaving the scene black
     * behind a fully-drawn Adwaita window.
     *
     * `'100'` is the right answer rather than a workaround: it is the dialect
     * the source is actually written in, and `ARB_ES2_compatibility` — CORE FROM
     * GL 4.1 — is precisely the extension that makes a desktop compiler accept
     * it. Measured on macOS 15.7.9 / GL 4.1 core, GLSL1-shaped body:
     * `100` OK, `110` FAIL, `120` FAIL.
     *
     * The version gate keeps the old answer where nothing better exists: below
     * GL 4.1 there is no `ARB_ES2_compatibility`, and such a context can only be
     * a compatibility profile anyway — which is exactly where `120` works.
     */
    _getGlsl1Version(es: boolean): string {
        return es ? '100' : this._atLeastGlVersion(4, 1) ? '100' : '120';
    }

    /**
     * The `#version` token of the context's OWN desktop GLSL — `'410'` for
     * GLSL 4.10 — for a versionless shader written in the MODERN dialect
     * (`in`/`out`, no `gl_FragColor`).
     *
     * Derived rather than a hand-picked floor, because the driver's own version
     * is by construction one it accepts, and on any context that can be a core
     * profile it is ≥ 1.40 — which is the whole requirement. Falls back to
     * `'130'` where no version can be read, the pre-core case the previous
     * hardcoded literal was right about.
     */
    protected _desktopGlslVersion(): string {
        const glsl = this._gl.getString(0x8b8c /* GL_SHADING_LANGUAGE_VERSION */);
        if (!glsl || glsl.startsWith('OpenGL ES ')) return '130';
        const [major, minor] = glsl.split('.', 2).map((part) => Number.parseInt(part, 10));
        if (!Number.isFinite(major) || !Number.isFinite(minor)) return '130';
        // "4.10" spells the minor as 10, "4.6" as 6 — `#version` wants two digits.
        return String(major * 100 + (minor >= 10 ? minor : minor * 10));
    }

    /**
     * Is the RAW GL version at least `major.minor`, on a DESKTOP context?
     *
     * False for GLES, whose versions answer a different question entirely.
     * Read off `glGetString(GL_VERSION)` rather than `getParameter(VERSION)`,
     * which this class answers with the WebGL spelling (`"WebGL 1.0 …"`) and so
     * cannot be parsed for a driver version.
     */
    protected _atLeastGlVersion(major: number, minor: number): boolean {
        const version = this._gl.getString(0x1f02 /* GL_VERSION */);
        if (!version || version.startsWith('OpenGL ES ')) return false;
        const [haveMajor, haveMinor] = version.split('.', 2).map((part) => Number.parseInt(part, 10));
        if (!Number.isFinite(haveMajor) || !Number.isFinite(haveMinor)) return false;
        return haveMajor > major || (haveMajor === major && haveMinor >= minor);
    }

    /**
     * The internal format to hand the DRIVER for a WebGL1 `texImage2D`.
     *
     * OES_texture_float uploads with an UNSIZED format (`RGBA` + `FLOAT`). GLES
     * derives float storage from the type; desktop GL leaves an unsized format's
     * storage to the driver, and nothing obliges it to choose float — an `RGBA8`
     * choice would clamp 1.5 to 1.0 behind an extension this context advertised.
     * Naming the sized float format keeps the promise on every desktop driver,
     * not only the ones that happen to choose float (macOS does, measured).
     * GLES keeps the unsized format it requires.
     */
    _nativeFloatInternalFormat(internalFormat: GLenum, type: GLenum): GLenum {
        if (type !== this.FLOAT || !this._atLeastGlVersion(3, 0)) return internalFormat;
        if (internalFormat === this.RGBA) return 0x8814; /* GL_RGBA32F */
        if (internalFormat === this.RGB) return 0x8815; /* GL_RGB32F */
        return internalFormat;
    }

    /** Cached answer of {@link _isCoreProfile}; `undefined` = not asked yet. */
    private _coreProfile: boolean | undefined;

    /**
     * Is this a desktop-GL CORE profile — the context that removed what WebGL
     * still has (legacy texture formats, `GENERATE_MIPMAP_HINT`)?
     *
     * ASKED, not inferred from the OS, exactly like the Vala side's
     * `needsDefaultVertexArray()`: `GL_CONTEXT_PROFILE_MASK` answers it, and a
     * compatibility profile (Mesa's `4.6 (Compatibility Profile)`) or GLES keeps
     * the legacy behaviour natively and must see no emulation. The mask only
     * exists from GL 3.2, the first version that can be core, so below it the
     * version gate IS the answer — and the query never queues an INVALID_ENUM
     * for a consumer's `getError()`.
     */
    _isCoreProfile(): boolean {
        if (this._coreProfile !== undefined) return this._coreProfile;
        let core = false;
        if (this._atLeastGlVersion(3, 2)) {
            const mask = this._gl.getParameteri(0x9126 /* GL_CONTEXT_PROFILE_MASK */);
            core = (mask & 0x1) /* GL_CONTEXT_CORE_PROFILE_BIT */ !== 0;
        }
        this._coreProfile = core;
        return core;
    }

    /** Cached answer of {@link _emulatesLegacyFormats}. */
    private _legacyFormatEmulation: boolean | undefined;

    /**
     * Does this context store `ALPHA` / `LUMINANCE` / `LUMINANCE_ALPHA` as
     * RED/RG + texture swizzle? A core profile removed the formats; the swizzle
     * that replaces them is core from GL 3.3, so a 3.2 core context has neither
     * and gets the driver's own answer.
     */
    _emulatesLegacyFormats(): boolean {
        if (this._legacyFormatEmulation === undefined) {
            this._legacyFormatEmulation = this._isCoreProfile() && this._atLeastGlVersion(3, 3);
        }
        return this._legacyFormatEmulation;
    }

    /**
     * How to store a legacy-format image on THIS context: the RED/RG + swizzle
     * storage where {@link _emulatesLegacyFormats}, `null` everywhere the driver
     * takes the legacy format as it is (GLES, compatibility profiles).
     */
    _legacyFormatStorage(format: GLenum, type: GLenum): LegacyFormatStorage | null {
        if (!isLegacyFormat(format) || !this._emulatesLegacyFormats()) return null;
        return coreStorageForLegacyFormat(format, type);
    }

    /**
     * Must a sub-upload of `format` into `texture` be refused (INVALID_OPERATION)
     * because it does not match the image's legacy format? WebGL, like GLES, wants
     * the format of a legacy image's sub-upload to be that legacy format. Only a
     * GLES driver says so itself: emulated RED storage cannot tell ALPHA from
     * LUMINANCE or from a genuine R8, and a desktop driver (core or compatibility)
     * converts any format — so the check is made here, on every context, from the
     * format JS recorded.
     */
    _legacySubImageMismatch(texture: WebGLTexture, format: GLenum): boolean {
        return (isLegacyFormat(format) || isLegacyFormat(texture._format)) && format !== texture._format;
    }

    /**
     * Point the texture bound to `target` at `swizzle` (`null` = identity).
     *
     * The swizzle is TEXTURE state, so it must follow the image: a texture that
     * held LUMINANCE and is re-specified as RGBA would otherwise keep sampling
     * (R, R, R, 1). WebGL exposes no swizzle of its own (not even WebGL 2), so
     * the emulation owns this state outright — no consumer value to preserve.
     * `_swizzled` spares the four calls on the common path, where a texture
     * never held a legacy format; without a texture to ask, an emulating
     * context always writes, and any other never has a swizzle to reset.
     */
    _setTextureSwizzle(target: GLenum, texture: WebGLTexture | null, swizzle: Swizzle | null): void {
        if (!swizzle && (texture ? !texture._swizzled : !this._emulatesLegacyFormats())) return;
        const values = swizzle ?? IDENTITY_SWIZZLE;
        const paramTarget = textureParameterTarget(target);
        for (let i = 0; i < 4; ++i) {
            this._gl.texParameteri(paramTarget, TEXTURE_SWIZZLE_PNAMES[i], values[i]);
        }
        if (texture) texture._swizzled = swizzle !== null;
    }

    /** Cached probe of fragment `highp float`; `undefined` = not probed yet. */
    _fragHighp: boolean | undefined;

    /** Cached answer of {@link _desktopGlslForEsDerivatives}; `undefined` = not probed yet. */
    private _esDerivativesDesktopGlsl: string | null | undefined;

    /**
     * The desktop GLSL version to respell a derivative-using GLSL ES 1.00
     * shader in — or `null` when the context compiles it as written.
     *
     * PROBED, once per context, rather than inferred from the OS or the GL
     * version: whether a desktop driver's ES 1.00 front end honours
     * `GL_OES_standard_derivatives` is the driver's own choice (macOS's does not;
     * nothing in the GL version says so), and compiling the smallest shader
     * that needs it is the question itself. A failed compile queues no GL error,
     * so the probe leaves nothing behind for a consumer's `getError()`.
     */
    _desktopGlslForEsDerivatives(): string | null {
        if (this._esDerivativesDesktopGlsl !== undefined) return this._esDerivativesDesktopGlsl;
        let answer: string | null = null;
        // GLES compiles its own dialect natively; below GL 4.1 a GLSL1 shader
        // is not compiled as `#version 100` at all (see `_getGlsl1Version`).
        if (this._atLeastGlVersion(4, 1)) {
            const id = this._gl.createShader(this.FRAGMENT_SHADER);
            this._gl.shaderSource(
                id,
                '#version 100\n#extension GL_OES_standard_derivatives : enable\nprecision mediump float;\n' +
                    'void main() { gl_FragColor = vec4(dFdx(gl_FragCoord.x)); }\n',
            );
            this._gl.compileShader(id);
            const compiles = !!this._gl.getShaderParameter(id, this.COMPILE_STATUS);
            this._gl.deleteShader(id);
            if (!compiles) answer = this._desktopGlslVersion();
        }
        this._esDerivativesDesktopGlsl = answer;
        return answer;
    }

    _checkOwns(object: unknown): boolean {
        return typeof object === 'object' && object !== null && (object as { _ctx?: unknown })._ctx === this;
    }

    _checkValid(object: unknown, Type: { new (...args: unknown[]): unknown }): boolean {
        return object instanceof Type && (object as { _: number })._ !== 0;
    }

    _checkWrapper(object: unknown, Wrapper: { new (...args: unknown[]): unknown }): boolean {
        if (!this._checkValid(object, Wrapper)) {
            this.setError(this.INVALID_VALUE);
            return false;
        } else if (!this._checkOwns(object)) {
            this.setError(this.INVALID_OPERATION);
            return false;
        }
        return true;
    }

    _isObject(object: unknown, method: string, Wrapper: { new (...args: unknown[]): unknown }): boolean {
        if (!(object === null || object === undefined) && !(object instanceof Wrapper)) {
            throw new TypeError(method + '(' + Wrapper.name + ')');
        }
        if (this._checkValid(object, Wrapper) && this._checkOwns(object)) {
            return true;
        }
        return false;
    }

    _checkStencilState(): boolean {
        if (!this._checkStencil) {
            return this._stencilState;
        }
        this._checkStencil = false;
        this._stencilState = true;
        if (
            this.getParameter(this.STENCIL_WRITEMASK) !== this.getParameter(this.STENCIL_BACK_WRITEMASK) ||
            this.getParameter(this.STENCIL_VALUE_MASK) !== this.getParameter(this.STENCIL_BACK_VALUE_MASK) ||
            this.getParameter(this.STENCIL_REF) !== this.getParameter(this.STENCIL_BACK_REF)
        ) {
            this.setError(this.INVALID_OPERATION);
            this._stencilState = false;
        }
        return this._stencilState;
    }

    _validGLSLIdentifier(str: string): boolean {
        return !(str.indexOf('webgl_') === 0 || str.indexOf('_webgl_') === 0 || str.length > 256);
    }

    _getParameterDirect(pname: GLenum): unknown {
        return this._gl.getParameterx(pname)?.deepUnpack();
    }

    /**
     * The `WebGLRenderingContext.getContextAttributes()` method returns a `WebGLContextAttributes`
     * object that contains the actual context parameters. Might return `null`, if the context is lost.
     * @see https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/getContextAttributes
     */
    getContextAttributes(): WebGLContextAttributes | null {
        return this._contextAttributes;
    }

    getExtension(name: string): unknown {
        const str = name.toLowerCase();
        if (str in this._extensions) {
            return this._extensions[str];
        }
        const ext = availableExtensions[str] ? availableExtensions[str](this) : null;
        if (ext) {
            this._extensions[str] = ext;
        }
        return ext;
    }

    getSupportedExtensions(): string[] {
        const exts = [
            'ANGLE_instanced_arrays',
            'STACKGL_resize_drawingbuffer',
            'STACKGL_destroy_context',
            // Unconditional: it reads `glGetString`, which every GL implementation
            // answers. Nothing to probe for.
            'WEBGL_debug_renderer_info',
        ];

        const supportedExts = this._gl.getSupportedExtensions() ?? [];

        // A GLES driver names these four as `GL_OES_*` extensions because GLES 2.0
        // lacks them. DESKTOP GL folded each into core long ago, so a desktop
        // driver has no reason to list the ES name, and macOS's GL 4.1 core does
        // not: reading the list alone hid three of them on every darwin context,
        // while Safari and Chrome expose all four on the same stack. So a feature
        // is advertised when the list names it OR the desktop version provides
        // it — the version, not the OS, is what makes the promise true.
        // `_atLeastGlVersion` answers false for GLES, where the list stays the
        // only source.
        if (supportedExts.indexOf('GL_OES_element_index_uint') >= 0 || this._atLeastGlVersion(1, 1)) {
            // 32-bit indices: `glDrawElements(GL_UNSIGNED_INT)` since GL 1.1.
            exts.push('OES_element_index_uint');
        }
        if (supportedExts.indexOf('GL_OES_standard_derivatives') >= 0 || this._atLeastGlVersion(2, 0)) {
            // `dFdx`/`dFdy`/`fwidth` are GLSL 1.10 built-ins (GL 2.0), and
            // `GL_FRAGMENT_SHADER_DERIVATIVE_HINT` shares the OES enum's value.
            exts.push('OES_standard_derivatives');
        }
        if (supportedExts.indexOf('GL_OES_texture_float') >= 0 || this._atLeastGlVersion(3, 0)) {
            // ARB_texture_float is core from GL 3.0. The unsized upload WebGL1
            // uses (`RGBA` + `FLOAT`) is passed through: desktop GL lets the
            // driver pick the storage, and macOS picks float (the spec's
            // out-of-[0, 1] round trip is what proves it, not this comment).
            exts.push('OES_texture_float');
        }
        if (supportedExts.indexOf('GL_OES_texture_float_linear') >= 0 || this._atLeastGlVersion(3, 0)) {
            // Desktop GL 3.0 made 32-bit float textures filterable; GLES never did.
            exts.push('OES_texture_float_linear');
        }
        if (
            supportedExts.indexOf('GL_OES_texture_half_float') >= 0 ||
            supportedExts.indexOf('GL_ARB_half_float_pixel') >= 0
        )
            exts.push('OES_texture_half_float');
        if (
            supportedExts.indexOf('GL_EXT_color_buffer_float') >= 0 ||
            supportedExts.indexOf('GL_ARB_color_buffer_float') >= 0
        )
            exts.push('EXT_color_buffer_float');
        if (supportedExts.indexOf('GL_EXT_color_buffer_half_float') >= 0) exts.push('EXT_color_buffer_half_float');
        if (supportedExts.indexOf('EXT_draw_buffers') >= 0) exts.push('WEBGL_draw_buffers');
        // The driver list spells every name with its `GL_` prefix; these two were
        // once looked up without it and so never matched on any driver.
        if (supportedExts.indexOf('GL_EXT_blend_minmax') >= 0 || this._atLeastGlVersion(1, 4)) {
            // MIN/MAX blend equations are core from GL 1.4 (the ARB imaging subset before it).
            exts.push('EXT_blend_minmax');
        }
        if (
            supportedExts.indexOf('GL_EXT_texture_filter_anisotropic') >= 0 ||
            supportedExts.indexOf('GL_ARB_texture_filter_anisotropic') >= 0 ||
            this._atLeastGlVersion(4, 6)
        ) {
            // Same enums under both names; core from GL 4.6.
            exts.push('EXT_texture_filter_anisotropic');
        }
        if (supportedExts.indexOf('GL_OES_vertex_array_object') >= 0) exts.push('OES_vertex_array_object');

        return exts;
    }

    getParameter(pname: GLenum = 0): unknown {
        switch (pname) {
            case this.ARRAY_BUFFER_BINDING:
                return this._vertexGlobalState._arrayBufferBinding;
            case this.ELEMENT_ARRAY_BUFFER_BINDING:
                return this._vertexObjectState._elementArrayBufferBinding;
            case this.CURRENT_PROGRAM:
                return this._activeProgram;
            case this.FRAMEBUFFER_BINDING:
                return this._activeFramebuffer;
            case this.RENDERBUFFER_BINDING:
                return this._activeRenderbuffer;
            case this.TEXTURE_BINDING_2D:
                return this._getActiveTextureUnit()._bind2D;
            case this.TEXTURE_BINDING_CUBE_MAP:
                return this._getActiveTextureUnit()._bindCube;
            case this.VERSION:
                return 'WebGL 1.0  ' + VERSION;
            case this.VENDOR:
                return '';
            case this.RENDERER:
                return 'ANGLE';

            // WEBGL_debug_renderer_info — the unmasked counterparts of the two
            // above, straight from the driver.
            case UNMASKED_VENDOR_WEBGL:
                return this._gl.getString(GL_VENDOR);
            case UNMASKED_RENDERER_WEBGL:
                return this._gl.getString(GL_RENDERER);
            case this.SHADING_LANGUAGE_VERSION:
                return 'WebGL GLSL ES 1.0 ';

            case this.COMPRESSED_TEXTURE_FORMATS:
                return new Uint32Array(0);

            // Int arrays — tracked in JS (native getParameterx crashes for array returns)
            case this.SCISSOR_BOX:
                return new Int32Array(this._scissorBox);
            case this.VIEWPORT:
                return new Int32Array(this._viewport);
            case this.MAX_VIEWPORT_DIMS:
                return new Int32Array([32767, 32767]);

            // Float arrays
            case this.ALIASED_LINE_WIDTH_RANGE:
            case this.ALIASED_POINT_SIZE_RANGE:
                return new Float32Array([1, 1]);
            case this.DEPTH_RANGE:
                return new Float32Array([0, 1]);
            case this.BLEND_COLOR:
            case this.COLOR_CLEAR_VALUE:
                return new Float32Array(this._gl.getParameterfv(pname, 4));

            case this.COLOR_WRITEMASK: {
                // Use getParameteriv: GLboolean/uint8 → bool/gint cast in Vala has a size
                // mismatch (1 byte vs 4 bytes per element), making getParameterbv unreliable.
                const iv = this._gl.getParameteriv(pname, 4);
                return [!!iv[0], !!iv[1], !!iv[2], !!iv[3]];
            }

            case this.DEPTH_CLEAR_VALUE:
            case this.LINE_WIDTH:
            case this.POLYGON_OFFSET_FACTOR:
            case this.POLYGON_OFFSET_UNITS:
            case this.SAMPLE_COVERAGE_VALUE:
                return this._gl.getParameterf(pname);

            case this.BLEND:
            case this.CULL_FACE:
            case this.DEPTH_TEST:
            case this.DEPTH_WRITEMASK:
            case this.DITHER:
            case this.POLYGON_OFFSET_FILL:
            case this.SAMPLE_COVERAGE_INVERT:
            case this.SCISSOR_TEST:
            case this.STENCIL_TEST:
            case this.UNPACK_PREMULTIPLY_ALPHA_WEBGL:
                // Use getParameteri (0/1) rather than getParameterb: the Vala GLboolean/bool
                // cast has a size mismatch that causes getParameterb to return wrong values.
                return !!this._gl.getParameteri(pname);

            case this.UNPACK_FLIP_Y_WEBGL:
                return this._unpackFlipY;

            // Answered from JS on every context: a core profile has no such
            // state to query (see `hint`), and elsewhere the two always agree.
            case this.GENERATE_MIPMAP_HINT:
                return this._generateMipmapHint;

            case this.ACTIVE_TEXTURE:
            case this.ALPHA_BITS:
            case this.BLEND_DST_ALPHA:
            case this.BLEND_DST_RGB:
            case this.BLEND_EQUATION_ALPHA:
            case this.BLEND_EQUATION_RGB:
            case this.BLEND_SRC_ALPHA:
            case this.BLEND_SRC_RGB:
            case this.BLUE_BITS:
            case this.CULL_FACE_MODE:
            case this.DEPTH_BITS:
            case this.DEPTH_FUNC:
            case this.FRONT_FACE:
            case this.GREEN_BITS:
                return this._gl.getParameteri(pname);

            // GL_MAX_RENDERBUFFER_SIZE is a per-context invariant — sampled once at
            // _init() time alongside _maxTextureSize and returned from the JS-side
            // cache on every call to avoid a native round-trip.
            case this.MAX_RENDERBUFFER_SIZE:
                return this._maxRenderbufferSize;

            case this.MAX_COMBINED_TEXTURE_IMAGE_UNITS:
            case this.MAX_CUBE_MAP_TEXTURE_SIZE:
            case this.MAX_FRAGMENT_UNIFORM_VECTORS:
            case this.MAX_TEXTURE_IMAGE_UNITS:
            case this.MAX_TEXTURE_SIZE:
            case this.MAX_VARYING_VECTORS:
            case this.MAX_VERTEX_ATTRIBS:
            case this.MAX_VERTEX_TEXTURE_IMAGE_UNITS:
            case this.MAX_VERTEX_UNIFORM_VECTORS:
            case this.PACK_ALIGNMENT:
            case this.RED_BITS:
            case this.SAMPLE_BUFFERS:
            case this.SAMPLES:
            case this.STENCIL_BACK_FAIL:
            case this.STENCIL_BACK_FUNC:
            case this.STENCIL_BACK_PASS_DEPTH_FAIL:
            case this.STENCIL_BACK_PASS_DEPTH_PASS:
            case this.STENCIL_BACK_REF:
            case this.STENCIL_BACK_VALUE_MASK:
            case this.STENCIL_BACK_WRITEMASK:
            case this.STENCIL_BITS:
            case this.STENCIL_CLEAR_VALUE:
            case this.STENCIL_FAIL:
            case this.STENCIL_FUNC:
            case this.STENCIL_PASS_DEPTH_FAIL:
            case this.STENCIL_PASS_DEPTH_PASS:
            case this.STENCIL_REF:
            case this.STENCIL_VALUE_MASK:
            case this.STENCIL_WRITEMASK:
            case this.SUBPIXEL_BITS:
            case this.UNPACK_ALIGNMENT:
            case this.UNPACK_COLORSPACE_CONVERSION_WEBGL:
                // Use getParameteri to avoid stale GL errors from getParameterx GVariant
                // conversion for pnames that the Vala switch doesn't explicitly handle.
                return this._gl.getParameteri(pname);

            case this.IMPLEMENTATION_COLOR_READ_FORMAT:
            case this.IMPLEMENTATION_COLOR_READ_TYPE:
                return this._getParameterDirect(pname);

            default:
                if (this._extensions.webgl_draw_buffers) {
                    // Structural shape of the (not-yet-implemented) WEBGL_draw_buffers extension.
                    const ext = this._extensions.webgl_draw_buffers as Record<
                        `DRAW_BUFFER${number}_WEBGL` | 'MAX_DRAW_BUFFERS_WEBGL' | 'MAX_COLOR_ATTACHMENTS_WEBGL',
                        GLenum
                    > & { _buffersState: number[] };
                    switch (pname) {
                        case ext.DRAW_BUFFER0_WEBGL:
                        case ext.DRAW_BUFFER1_WEBGL:
                        case ext.DRAW_BUFFER2_WEBGL:
                        case ext.DRAW_BUFFER3_WEBGL:
                        case ext.DRAW_BUFFER4_WEBGL:
                        case ext.DRAW_BUFFER5_WEBGL:
                        case ext.DRAW_BUFFER6_WEBGL:
                        case ext.DRAW_BUFFER7_WEBGL:
                        case ext.DRAW_BUFFER8_WEBGL:
                        case ext.DRAW_BUFFER9_WEBGL:
                        case ext.DRAW_BUFFER10_WEBGL:
                        case ext.DRAW_BUFFER11_WEBGL:
                        case ext.DRAW_BUFFER12_WEBGL:
                        case ext.DRAW_BUFFER13_WEBGL:
                        case ext.DRAW_BUFFER14_WEBGL:
                        case ext.DRAW_BUFFER15_WEBGL:
                            if (ext._buffersState.length === 1 && ext._buffersState[0] === this.BACK) {
                                return this.BACK;
                            }
                            return this._getParameterDirect(pname);
                        case ext.MAX_DRAW_BUFFERS_WEBGL:
                        case ext.MAX_COLOR_ATTACHMENTS_WEBGL:
                            return this._getParameterDirect(pname);
                    }
                }

                const oesStd = this._extensions.oes_standard_derivatives as
                    | { FRAGMENT_SHADER_DERIVATIVE_HINT_OES: GLenum }
                    | undefined;
                if (oesStd && pname === oesStd.FRAGMENT_SHADER_DERIVATIVE_HINT_OES) {
                    return this._getParameterDirect(pname);
                }

                const anisoExt = this._extensions.ext_texture_filter_anisotropic as
                    | { MAX_TEXTURE_MAX_ANISOTROPY_EXT: GLenum }
                    | undefined;
                if (anisoExt && pname === anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT) {
                    // A float, and one the native `getParameterx` switch does not
                    // know (it answered a NULL Variant) — so read it as a float.
                    return this._gl.getParameterf(pname);
                }

                const oesVao = this._extensions.oes_vertex_array_object as
                    | { VERTEX_ARRAY_BINDING_OES: GLenum; _activeVertexArrayObject: unknown }
                    | undefined;
                if (oesVao && pname === oesVao.VERTEX_ARRAY_BINDING_OES) {
                    return oesVao._activeVertexArrayObject;
                }

                this.setError(this.INVALID_ENUM);
                return null;
        }
    }

    destroy(): void {
        warnNotImplemented('destroy');
    }
}

// Wire focused method groups into WebGLContextBase.prototype.
// Imported eagerly so the augmentation interfaces in each module merge into
// `WebGLContextBase` at type-check time. The actual prototype assignment runs
// after the class is fully declared, sidestepping the circular-import trap that
// would leave `WebGLContextBase` undefined inside the split modules.
import { installAllContextMethods } from './context/index.js';
installAllContextMethods(WebGLContextBase.prototype);
