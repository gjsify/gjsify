
namespace Gwebgl {

    using GL;

    public errordomain TypeError {
        CODE
    }

    // WebGL constants
    // See https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/Constants#pixel_storage_modes

    // Pixel storage modes
    public const int UNPACK_FLIP_Y_WEBGL = 0x9240;
    public const int UNPACK_PREMULTIPLY_ALPHA_WEBGL = 0x9241;
    public const int UNPACK_COLORSPACE_CONVERSION_WEBGL = 0x9243;

    // WebGL constants which are not part of OpenGL ES
    public const int CONTEXT_LOST_WEBGL = 0x9242;
    public const int BROWSER_DEFAULT_WEBGL = 0x9244;

    // ANGLE_instanced_arrays

    /** Describes the frequency divisor used for instanced rendering. */
    public const int VERTEX_ATTRIB_ARRAY_DIVISOR_ANGLE = 0x88FE;

    // WEBGL_debug_renderer_info

    /** Passed to `getParameter` to get the vendor string of the graphics driver. */
    public const int UNMASKED_VENDOR_WEBGL = 0x9245;
    /** Passed to `getParameter` to get the renderer string of the graphics driver. */
    public const int UNMASKED_RENDERER_WEBGL = 0x9246;

    // WebGL Extensions

    /** Maximum number of draw buffers */
    public const int MAX_DRAW_BUFFERS_WEBGL = 0x8824;
    /** Returns the maximum available anisotropy. */
    public const int MAX_TEXTURE_MAX_ANISOTROPY_EXT = 0x84FF;
    /** Passed to texParameter to set the desired maximum anisotropy for a texture. */
    public const int TEXTURE_MAX_ANISOTROPY_EXT = 0x84FE;

    public const int STENCIL_INDEX = 0x1901;
    public const int VERSION = 0x1F02;
    public const int IMPLEMENTATION_COLOR_READ_TYPE = 0x8B9A;
    public const int IMPLEMENTATION_COLOR_READ_FORMAT = 0x8B9B;

    public class WebGLRenderingContextBase: Object {
        HashTable<string, int> webgl_constants = new HashTable<string, int> (str_hash, str_equal);

        protected bool unpack_flip_y = false;
        protected bool unpack_premultiply_alpha = false;
        protected int unpack_colorspace_conversion = 0x9244;
        protected int unpack_alignment = 4;
        protected int lastError = GL_NO_ERROR;

        /**
         * The `#version` token to rewrite a GLSL ES 3.00 shader to, or 0 when
         * this context needs no rewrite. See {@link translateShaderDialect}.
         */
        protected int shader_dialect_target = 0;

        /**
         * The vertex-array object that STANDS IN for WebGL's object 0.
         *
         * 0 means "this context does not need one" — which is every context but
         * a desktop-GL CORE profile. See {@link ensureDefaultVertexArray}.
         *
         * Typed `uint`, not `GL.GLuint`, although every call it feeds takes the
         * latter: a protected field is a PUBLIC field in the GIR, and
         * `g-ir-compiler` cannot resolve `GL.GLuint` there (the GL vapi is a
         * binding this typelib does not depend on) — it fails the typelib build
         * outright. `GLuint` is `uint`, so the casts at the two use sites are
         * spelling, not conversion.
         */
        protected uint default_vao = 0;

        /**
         * The `Gdk.GLContext` this object's calls belong to; without one, the
         * context that is current at construction.
         *
         * Handed over and not only read from the thread, because the caller's
         * `make_current()` can be undone before `construct` runs: marshalling the
         * constructor call allocates in the JS engine, and a collection there may
         * free a `Gdk.Texture`, for which GTK makes its own context current.
         *
         * A plain `Object` for the reason `default_vao` is a plain `uint`: the GIR
         * valac writes includes GObject and GLib only.
         */
        public Object? gl_context { get; construct; }

        private Gdk.GLContext? own_context = null;

        public WebGLRenderingContextBase() {

        }

        /* Constructor */
        construct {
            own_context = (gl_context as Gdk.GLContext) ?? Gdk.GLContext.get_current();
            useOwnContext();

            // Done HERE and not from the JS layer, although the JS `_init()` is
            // where the other once-per-context GL fact (GtkGLArea's FBO id) is
            // captured. Two reasons, both concrete: the context is ALREADY current
            // at this point — the bridge constructs this object inside GtkGLArea's
            // render signal, which is exactly what lets `_init()` read
            // `GL_FRAMEBUFFER_BINDING` one line later — and a stand-in for object 0
            // is an invariant of the context rather than something a consumer opts
            // into. Calling it from TypeScript would additionally need a
            // regenerated `@girs/gwebgl-0.1`, which is a PINNED published package,
            // so the fix would have had to wait on a types release to reach the
            // platform it fixes. It stays PUBLIC so it is callable and inspectable
            // once those types catch up, and it is idempotent.
            ensureDefaultVertexArray();
            // Decided ONCE, here, for the same reason and at the same moment as
            // the stand-in VAO above: the context is current, and the answer
            // cannot change for its lifetime. Doing it per `shaderSource()` call
            // would put two `glGetString`s and an extension walk on the path a
            // renderer takes for every shader it compiles.
            shader_dialect_target = detectShaderDialectTarget();

            this.webgl_constants.insert("UNPACK_FLIP_Y_WEBGL", UNPACK_FLIP_Y_WEBGL);
            this.webgl_constants.insert("UNPACK_PREMULTIPLY_ALPHA_WEBGL", UNPACK_PREMULTIPLY_ALPHA_WEBGL);
            this.webgl_constants.insert("UNPACK_COLORSPACE_CONVERSION_WEBGL", UNPACK_COLORSPACE_CONVERSION_WEBGL);
            this.webgl_constants.insert("CONTEXT_LOST_WEBGL", CONTEXT_LOST_WEBGL);
            this.webgl_constants.insert("BROWSER_DEFAULT_WEBGL", BROWSER_DEFAULT_WEBGL);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_DIVISOR_ANGLE", VERTEX_ATTRIB_ARRAY_DIVISOR_ANGLE);
            this.webgl_constants.insert("UNMASKED_VENDOR_WEBGL", UNMASKED_VENDOR_WEBGL);
            this.webgl_constants.insert("UNMASKED_RENDERER_WEBGL", UNMASKED_RENDERER_WEBGL);
            this.webgl_constants.insert("MAX_DRAW_BUFFERS_WEBGL", MAX_DRAW_BUFFERS_WEBGL);
            this.webgl_constants.insert("MAX_TEXTURE_MAX_ANISOTROPY_EXT", MAX_TEXTURE_MAX_ANISOTROPY_EXT);
            this.webgl_constants.insert("TEXTURE_MAX_ANISOTROPY_EXT", TEXTURE_MAX_ANISOTROPY_EXT);
            this.webgl_constants.insert("STENCIL_INDEX", STENCIL_INDEX);
            this.webgl_constants.insert("VERSION", VERSION);
            this.webgl_constants.insert("IMPLEMENTATION_COLOR_READ_TYPE", IMPLEMENTATION_COLOR_READ_TYPE);
            this.webgl_constants.insert("IMPLEMENTATION_COLOR_READ_FORMAT", IMPLEMENTATION_COLOR_READ_FORMAT);
            this.webgl_constants.insert("DEPTH_STENCIL", GL_DEPTH_STENCIL_OES);
            this.webgl_constants.insert("DEPTH_STENCIL_ATTACHMENT", GL_DEPTH_STENCIL_ATTACHMENT);
            

            // Also part of OpenGL ES
            this.webgl_constants.insert("ACTIVE_ATTRIBUTES", GL_ACTIVE_ATTRIBUTES);
            this.webgl_constants.insert("ACTIVE_TEXTURE", GL_ACTIVE_TEXTURE);
            this.webgl_constants.insert("ACTIVE_UNIFORMS", GL_ACTIVE_UNIFORMS);
            this.webgl_constants.insert("ALIASED_LINE_WIDTH_RANGE", GL_ALIASED_LINE_WIDTH_RANGE);
            this.webgl_constants.insert("ALIASED_POINT_SIZE_RANGE", GL_ALIASED_POINT_SIZE_RANGE);
            this.webgl_constants.insert("ALPHA", GL_ALPHA);
            this.webgl_constants.insert("ALPHA_BITS", GL_ALPHA_BITS);
            this.webgl_constants.insert("ALWAYS", GL_ALWAYS);
            this.webgl_constants.insert("ARRAY_BUFFER", GL_ARRAY_BUFFER);
            this.webgl_constants.insert("ARRAY_BUFFER_BINDING", GL_ARRAY_BUFFER_BINDING);
            this.webgl_constants.insert("ATTACHED_SHADERS", GL_ATTACHED_SHADERS);
            this.webgl_constants.insert("BACK", GL_BACK);
            this.webgl_constants.insert("BLEND", GL_BLEND);
            this.webgl_constants.insert("BLEND_COLOR", GL_BLEND_COLOR);
            this.webgl_constants.insert("BLEND_DST_ALPHA", GL_BLEND_DST_ALPHA);
            this.webgl_constants.insert("BLEND_DST_RGB", GL_BLEND_DST_RGB);
            this.webgl_constants.insert("BLEND_EQUATION", GL_BLEND_EQUATION);
            this.webgl_constants.insert("BLEND_EQUATION_ALPHA", GL_BLEND_EQUATION_ALPHA);
            this.webgl_constants.insert("BLEND_EQUATION_RGB", GL_BLEND_EQUATION_RGB);
            this.webgl_constants.insert("BLEND_SRC_ALPHA", GL_BLEND_SRC_ALPHA);
            this.webgl_constants.insert("BLEND_SRC_RGB", GL_BLEND_SRC_RGB);
            this.webgl_constants.insert("BLUE_BITS", GL_BLUE_BITS);
            this.webgl_constants.insert("BOOL", GL_BOOL);
            this.webgl_constants.insert("BOOL_VEC2", GL_BOOL_VEC2);
            this.webgl_constants.insert("BOOL_VEC3", GL_BOOL_VEC3);
            this.webgl_constants.insert("BOOL_VEC4", GL_BOOL_VEC4);
            this.webgl_constants.insert("BUFFER_SIZE", GL_BUFFER_SIZE);
            this.webgl_constants.insert("BUFFER_USAGE", GL_BUFFER_USAGE);
            this.webgl_constants.insert("BYTE", GL_BYTE);
            this.webgl_constants.insert("CCW", GL_CCW);
            this.webgl_constants.insert("CLAMP_TO_EDGE", GL_CLAMP_TO_EDGE);
            this.webgl_constants.insert("COLOR_ATTACHMENT0", GL_COLOR_ATTACHMENT0);
            this.webgl_constants.insert("COLOR_BUFFER_BIT", GL_COLOR_BUFFER_BIT);
            this.webgl_constants.insert("COLOR_CLEAR_VALUE", GL_COLOR_CLEAR_VALUE);
            this.webgl_constants.insert("COLOR_WRITEMASK", GL_COLOR_WRITEMASK);
            this.webgl_constants.insert("COMPILE_STATUS", GL_COMPILE_STATUS);
            this.webgl_constants.insert("COMPRESSED_TEXTURE_FORMATS", GL_COMPRESSED_TEXTURE_FORMATS);
            this.webgl_constants.insert("CONSTANT_ALPHA", GL_CONSTANT_ALPHA);
            this.webgl_constants.insert("CONSTANT_COLOR", GL_CONSTANT_COLOR);
            this.webgl_constants.insert("CULL_FACE", GL_CULL_FACE);
            this.webgl_constants.insert("CULL_FACE_MODE", GL_CULL_FACE_MODE);
            this.webgl_constants.insert("CURRENT_PROGRAM", GL_CURRENT_PROGRAM);
            this.webgl_constants.insert("CURRENT_VERTEX_ATTRIB", GL_CURRENT_VERTEX_ATTRIB);
            this.webgl_constants.insert("CW", GL_CW);
            this.webgl_constants.insert("DECR", GL_DECR);
            this.webgl_constants.insert("DECR_WRAP", GL_DECR_WRAP);
            this.webgl_constants.insert("DELETE_STATUS", GL_DELETE_STATUS);
            this.webgl_constants.insert("DEPTH_ATTACHMENT", GL_DEPTH_ATTACHMENT);
            this.webgl_constants.insert("DEPTH_BITS", GL_DEPTH_BITS);
            this.webgl_constants.insert("DEPTH_BUFFER_BIT", GL_DEPTH_BUFFER_BIT);
            this.webgl_constants.insert("DEPTH_CLEAR_VALUE", GL_DEPTH_CLEAR_VALUE);
            this.webgl_constants.insert("DEPTH_COMPONENT", GL_DEPTH_COMPONENT);
            this.webgl_constants.insert("DEPTH_COMPONENT16", GL_DEPTH_COMPONENT16);
            this.webgl_constants.insert("DEPTH_FUNC", GL_DEPTH_FUNC);
            this.webgl_constants.insert("DEPTH_RANGE", GL_DEPTH_RANGE);
            this.webgl_constants.insert("DEPTH_TEST", GL_DEPTH_TEST);
            this.webgl_constants.insert("DEPTH_WRITEMASK", GL_DEPTH_WRITEMASK);
            this.webgl_constants.insert("DITHER", GL_DITHER);
            this.webgl_constants.insert("DONT_CARE", GL_DONT_CARE);
            this.webgl_constants.insert("DST_ALPHA", GL_DST_ALPHA);
            this.webgl_constants.insert("DST_COLOR", GL_DST_COLOR);
            this.webgl_constants.insert("DYNAMIC_DRAW", GL_DYNAMIC_DRAW);
            this.webgl_constants.insert("ELEMENT_ARRAY_BUFFER", GL_ELEMENT_ARRAY_BUFFER);
            this.webgl_constants.insert("ELEMENT_ARRAY_BUFFER_BINDING", GL_ELEMENT_ARRAY_BUFFER_BINDING);
            this.webgl_constants.insert("EQUAL", GL_EQUAL);
            this.webgl_constants.insert("FASTEST", GL_FASTEST);
            this.webgl_constants.insert("FLOAT", GL_FLOAT);
            this.webgl_constants.insert("FLOAT_MAT2", GL_FLOAT_MAT2);
            this.webgl_constants.insert("FLOAT_MAT3", GL_FLOAT_MAT3);
            this.webgl_constants.insert("FLOAT_MAT4", GL_FLOAT_MAT4);
            this.webgl_constants.insert("FLOAT_VEC2", GL_FLOAT_VEC2);
            this.webgl_constants.insert("FLOAT_VEC3", GL_FLOAT_VEC3);
            this.webgl_constants.insert("FLOAT_VEC4", GL_FLOAT_VEC4);
            this.webgl_constants.insert("FRAGMENT_SHADER", GL_FRAGMENT_SHADER);
            this.webgl_constants.insert("FRAMEBUFFER", GL_FRAMEBUFFER);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_OBJECT_NAME", GL_FRAMEBUFFER_ATTACHMENT_OBJECT_NAME);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE", GL_FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_TEXTURE_CUBE_MAP_FACE", GL_FRAMEBUFFER_ATTACHMENT_TEXTURE_CUBE_MAP_FACE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_TEXTURE_LEVEL", GL_FRAMEBUFFER_ATTACHMENT_TEXTURE_LEVEL);
            this.webgl_constants.insert("FRAMEBUFFER_BINDING", GL_FRAMEBUFFER_BINDING);
            this.webgl_constants.insert("FRAMEBUFFER_COMPLETE", GL_FRAMEBUFFER_COMPLETE);
            this.webgl_constants.insert("FRAMEBUFFER_INCOMPLETE_ATTACHMENT", GL_FRAMEBUFFER_INCOMPLETE_ATTACHMENT);
            this.webgl_constants.insert("FRAMEBUFFER_INCOMPLETE_DIMENSIONS", GL_FRAMEBUFFER_INCOMPLETE_DIMENSIONS_OES);
            this.webgl_constants.insert("FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT", GL_FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT);
            this.webgl_constants.insert("FRAMEBUFFER_UNSUPPORTED", GL_FRAMEBUFFER_UNSUPPORTED);
            this.webgl_constants.insert("FRONT", GL_FRONT);
            this.webgl_constants.insert("FRONT_AND_BACK", GL_FRONT_AND_BACK);
            this.webgl_constants.insert("FRONT_FACE", GL_FRONT_FACE);
            this.webgl_constants.insert("FUNC_ADD", GL_FUNC_ADD);
            this.webgl_constants.insert("FUNC_REVERSE_SUBTRACT", GL_FUNC_REVERSE_SUBTRACT);
            this.webgl_constants.insert("FUNC_SUBTRACT", GL_FUNC_SUBTRACT);
            this.webgl_constants.insert("GENERATE_MIPMAP_HINT", GL_GENERATE_MIPMAP_HINT);
            this.webgl_constants.insert("GEQUAL", GL_GEQUAL);
            this.webgl_constants.insert("GREATER", GL_GREATER);
            this.webgl_constants.insert("GREEN_BITS", GL_GREEN_BITS);
            this.webgl_constants.insert("HIGH_FLOAT", GL_HIGH_FLOAT);
            this.webgl_constants.insert("HIGH_INT", GL_HIGH_INT);
            this.webgl_constants.insert("IMPLEMENTATION_COLOR_READ_FORMAT", GL_IMPLEMENTATION_COLOR_READ_FORMAT);
            this.webgl_constants.insert("IMPLEMENTATION_COLOR_READ_TYPE", GL_IMPLEMENTATION_COLOR_READ_TYPE);
            this.webgl_constants.insert("INCR", GL_INCR);
            this.webgl_constants.insert("INCR_WRAP", GL_INCR_WRAP);
            this.webgl_constants.insert("INT", GL_INT);
            this.webgl_constants.insert("INT_VEC2", GL_INT_VEC2);
            this.webgl_constants.insert("INT_VEC3", GL_INT_VEC3);
            this.webgl_constants.insert("INT_VEC4", GL_INT_VEC4);
            this.webgl_constants.insert("INVALID_ENUM", GL_INVALID_ENUM);
            this.webgl_constants.insert("INVALID_FRAMEBUFFER_OPERATION", GL_INVALID_FRAMEBUFFER_OPERATION);
            this.webgl_constants.insert("INVALID_OPERATION", GL_INVALID_OPERATION);
            this.webgl_constants.insert("INVALID_VALUE", GL_INVALID_VALUE);
            this.webgl_constants.insert("INVERT", GL_INVERT);
            this.webgl_constants.insert("KEEP", GL_KEEP);
            this.webgl_constants.insert("LEQUAL", GL_LEQUAL);
            this.webgl_constants.insert("LESS", GL_LESS);
            this.webgl_constants.insert("LINEAR", GL_LINEAR);
            this.webgl_constants.insert("LINEAR_MIPMAP_LINEAR", GL_LINEAR_MIPMAP_LINEAR);
            this.webgl_constants.insert("LINEAR_MIPMAP_NEAREST", GL_LINEAR_MIPMAP_NEAREST);
            this.webgl_constants.insert("LINES", GL_LINES);
            this.webgl_constants.insert("LINE_LOOP", GL_LINE_LOOP);
            this.webgl_constants.insert("LINE_STRIP", GL_LINE_STRIP);
            this.webgl_constants.insert("LINE_WIDTH", GL_LINE_WIDTH);
            this.webgl_constants.insert("LINK_STATUS", GL_LINK_STATUS);
            this.webgl_constants.insert("LOW_FLOAT", GL_LOW_FLOAT);
            this.webgl_constants.insert("LOW_INT", GL_LOW_INT);
            this.webgl_constants.insert("LUMINANCE", GL_LUMINANCE);
            this.webgl_constants.insert("LUMINANCE_ALPHA", GL_LUMINANCE_ALPHA);
            this.webgl_constants.insert("MAX_COMBINED_TEXTURE_IMAGE_UNITS", GL_MAX_COMBINED_TEXTURE_IMAGE_UNITS);
            this.webgl_constants.insert("MAX_CUBE_MAP_TEXTURE_SIZE", GL_MAX_CUBE_MAP_TEXTURE_SIZE);
            this.webgl_constants.insert("MAX_FRAGMENT_UNIFORM_VECTORS", GL_MAX_FRAGMENT_UNIFORM_VECTORS);
            this.webgl_constants.insert("MAX_RENDERBUFFER_SIZE", GL_MAX_RENDERBUFFER_SIZE);
            this.webgl_constants.insert("MAX_TEXTURE_IMAGE_UNITS", GL_MAX_TEXTURE_IMAGE_UNITS);
            this.webgl_constants.insert("MAX_TEXTURE_SIZE", GL_MAX_TEXTURE_SIZE);
            this.webgl_constants.insert("MAX_VARYING_VECTORS", GL_MAX_VARYING_VECTORS);
            this.webgl_constants.insert("MAX_VERTEX_ATTRIBS", GL_MAX_VERTEX_ATTRIBS);
            this.webgl_constants.insert("MAX_VERTEX_TEXTURE_IMAGE_UNITS", GL_MAX_VERTEX_TEXTURE_IMAGE_UNITS);
            this.webgl_constants.insert("MAX_VERTEX_UNIFORM_VECTORS", GL_MAX_VERTEX_UNIFORM_VECTORS);
            this.webgl_constants.insert("MAX_VIEWPORT_DIMS", GL_MAX_VIEWPORT_DIMS);
            this.webgl_constants.insert("MEDIUM_FLOAT", GL_MEDIUM_FLOAT);
            this.webgl_constants.insert("MEDIUM_INT", GL_MEDIUM_INT);
            this.webgl_constants.insert("MIRRORED_REPEAT", GL_MIRRORED_REPEAT);
            this.webgl_constants.insert("NEAREST", GL_NEAREST);
            this.webgl_constants.insert("NEAREST_MIPMAP_LINEAR", GL_NEAREST_MIPMAP_LINEAR);
            this.webgl_constants.insert("NEAREST_MIPMAP_NEAREST", GL_NEAREST_MIPMAP_NEAREST);
            this.webgl_constants.insert("NEVER", GL_NEVER);
            this.webgl_constants.insert("NICEST", GL_NICEST);
            this.webgl_constants.insert("NONE", GL_NONE);
            this.webgl_constants.insert("NOTEQUAL", GL_NOTEQUAL);
            this.webgl_constants.insert("NO_ERROR", GL_NO_ERROR);
            this.webgl_constants.insert("ONE", GL_ONE);
            this.webgl_constants.insert("ONE_MINUS_CONSTANT_ALPHA", GL_ONE_MINUS_CONSTANT_ALPHA);
            this.webgl_constants.insert("ONE_MINUS_CONSTANT_COLOR", GL_ONE_MINUS_CONSTANT_COLOR);
            this.webgl_constants.insert("ONE_MINUS_DST_ALPHA", GL_ONE_MINUS_DST_ALPHA);
            this.webgl_constants.insert("ONE_MINUS_DST_COLOR", GL_ONE_MINUS_DST_COLOR);
            this.webgl_constants.insert("ONE_MINUS_SRC_ALPHA", GL_ONE_MINUS_SRC_ALPHA);
            this.webgl_constants.insert("ONE_MINUS_SRC_COLOR", GL_ONE_MINUS_SRC_COLOR);
            this.webgl_constants.insert("OUT_OF_MEMORY", GL_OUT_OF_MEMORY);
            this.webgl_constants.insert("PACK_ALIGNMENT", GL_PACK_ALIGNMENT);
            this.webgl_constants.insert("POINTS", GL_POINTS);
            this.webgl_constants.insert("POLYGON_OFFSET_FACTOR", GL_POLYGON_OFFSET_FACTOR);
            this.webgl_constants.insert("POLYGON_OFFSET_FILL", GL_POLYGON_OFFSET_FILL);
            this.webgl_constants.insert("POLYGON_OFFSET_UNITS", GL_POLYGON_OFFSET_UNITS);
            this.webgl_constants.insert("RED_BITS", GL_RED_BITS);
            this.webgl_constants.insert("RENDERBUFFER", GL_RENDERBUFFER);
            this.webgl_constants.insert("RENDERBUFFER_ALPHA_SIZE", GL_RENDERBUFFER_ALPHA_SIZE);
            this.webgl_constants.insert("RENDERBUFFER_BINDING", GL_RENDERBUFFER_BINDING);
            this.webgl_constants.insert("RENDERBUFFER_BLUE_SIZE", GL_RENDERBUFFER_BLUE_SIZE);
            this.webgl_constants.insert("RENDERBUFFER_DEPTH_SIZE", GL_RENDERBUFFER_DEPTH_SIZE);
            this.webgl_constants.insert("RENDERBUFFER_GREEN_SIZE", GL_RENDERBUFFER_GREEN_SIZE);
            this.webgl_constants.insert("RENDERBUFFER_HEIGHT", GL_RENDERBUFFER_HEIGHT);
            this.webgl_constants.insert("RENDERBUFFER_INTERNAL_FORMAT", GL_RENDERBUFFER_INTERNAL_FORMAT);
            this.webgl_constants.insert("RENDERBUFFER_RED_SIZE", GL_RENDERBUFFER_RED_SIZE);
            this.webgl_constants.insert("RENDERBUFFER_STENCIL_SIZE", GL_RENDERBUFFER_STENCIL_SIZE);
            this.webgl_constants.insert("RENDERBUFFER_WIDTH", GL_RENDERBUFFER_WIDTH);
            this.webgl_constants.insert("RENDERER", GL_RENDERER);
            this.webgl_constants.insert("REPEAT", GL_REPEAT);
            this.webgl_constants.insert("REPLACE", GL_REPLACE);
            this.webgl_constants.insert("RGB", GL_RGB);
            this.webgl_constants.insert("RGB565", GL_RGB565);
            this.webgl_constants.insert("RGB5_A1", GL_RGB5_A1);
            this.webgl_constants.insert("RGBA", GL_RGBA);
            this.webgl_constants.insert("RGBA4", GL_RGBA4);
            this.webgl_constants.insert("SAMPLER_2D", GL_SAMPLER_2D);
            this.webgl_constants.insert("SAMPLER_CUBE", GL_SAMPLER_CUBE);
            this.webgl_constants.insert("SAMPLES", GL_SAMPLES);
            this.webgl_constants.insert("SAMPLE_ALPHA_TO_COVERAGE", GL_SAMPLE_ALPHA_TO_COVERAGE);
            this.webgl_constants.insert("SAMPLE_BUFFERS", GL_SAMPLE_BUFFERS);
            this.webgl_constants.insert("SAMPLE_COVERAGE", GL_SAMPLE_COVERAGE);
            this.webgl_constants.insert("SAMPLE_COVERAGE_INVERT", GL_SAMPLE_COVERAGE_INVERT);
            this.webgl_constants.insert("SAMPLE_COVERAGE_VALUE", GL_SAMPLE_COVERAGE_VALUE);
            this.webgl_constants.insert("SCISSOR_BOX", GL_SCISSOR_BOX);
            this.webgl_constants.insert("SCISSOR_TEST", GL_SCISSOR_TEST);
            this.webgl_constants.insert("SHADER_TYPE", GL_SHADER_TYPE);
            this.webgl_constants.insert("SHADING_LANGUAGE_VERSION", GL_SHADING_LANGUAGE_VERSION);
            this.webgl_constants.insert("SHORT", GL_SHORT);
            this.webgl_constants.insert("SRC_ALPHA", GL_SRC_ALPHA);
            this.webgl_constants.insert("SRC_ALPHA_SATURATE", GL_SRC_ALPHA_SATURATE);
            this.webgl_constants.insert("SRC_COLOR", GL_SRC_COLOR);
            this.webgl_constants.insert("STATIC_DRAW", GL_STATIC_DRAW);
            this.webgl_constants.insert("STENCIL_ATTACHMENT", GL_STENCIL_ATTACHMENT);
            this.webgl_constants.insert("STENCIL_BACK_FAIL", GL_STENCIL_BACK_FAIL);
            this.webgl_constants.insert("STENCIL_BACK_FUNC", GL_STENCIL_BACK_FUNC);
            this.webgl_constants.insert("STENCIL_BACK_PASS_DEPTH_FAIL", GL_STENCIL_BACK_PASS_DEPTH_FAIL);
            this.webgl_constants.insert("STENCIL_BACK_PASS_DEPTH_PASS", GL_STENCIL_BACK_PASS_DEPTH_PASS);
            this.webgl_constants.insert("STENCIL_BACK_REF", GL_STENCIL_BACK_REF);
            this.webgl_constants.insert("STENCIL_BACK_VALUE_MASK", GL_STENCIL_BACK_VALUE_MASK);
            this.webgl_constants.insert("STENCIL_BACK_WRITEMASK", GL_STENCIL_BACK_WRITEMASK);
            this.webgl_constants.insert("STENCIL_BITS", GL_STENCIL_BITS);
            this.webgl_constants.insert("STENCIL_BUFFER_BIT", GL_STENCIL_BUFFER_BIT);
            this.webgl_constants.insert("STENCIL_CLEAR_VALUE", GL_STENCIL_CLEAR_VALUE);
            this.webgl_constants.insert("STENCIL_FAIL", GL_STENCIL_FAIL);
            this.webgl_constants.insert("STENCIL_FUNC", GL_STENCIL_FUNC);
            this.webgl_constants.insert("STENCIL_INDEX8", GL_STENCIL_INDEX8);
            this.webgl_constants.insert("STENCIL_PASS_DEPTH_FAIL", GL_STENCIL_PASS_DEPTH_FAIL);
            this.webgl_constants.insert("STENCIL_PASS_DEPTH_PASS", GL_STENCIL_PASS_DEPTH_PASS);
            this.webgl_constants.insert("STENCIL_REF", GL_STENCIL_REF);
            this.webgl_constants.insert("STENCIL_TEST", GL_STENCIL_TEST);
            this.webgl_constants.insert("STENCIL_VALUE_MASK", GL_STENCIL_VALUE_MASK);
            this.webgl_constants.insert("STENCIL_WRITEMASK", GL_STENCIL_WRITEMASK);
            this.webgl_constants.insert("STREAM_DRAW", GL_STREAM_DRAW);
            this.webgl_constants.insert("SUBPIXEL_BITS", GL_SUBPIXEL_BITS);
            this.webgl_constants.insert("TEXTURE", GL_TEXTURE);
            this.webgl_constants.insert("TEXTURE0", GL_TEXTURE0);
            this.webgl_constants.insert("TEXTURE1", GL_TEXTURE1);
            this.webgl_constants.insert("TEXTURE10", GL_TEXTURE10);
            this.webgl_constants.insert("TEXTURE11", GL_TEXTURE11);
            this.webgl_constants.insert("TEXTURE12", GL_TEXTURE12);
            this.webgl_constants.insert("TEXTURE13", GL_TEXTURE13);
            this.webgl_constants.insert("TEXTURE14", GL_TEXTURE14);
            this.webgl_constants.insert("TEXTURE15", GL_TEXTURE15);
            this.webgl_constants.insert("TEXTURE16", GL_TEXTURE16);
            this.webgl_constants.insert("TEXTURE17", GL_TEXTURE17);
            this.webgl_constants.insert("TEXTURE18", GL_TEXTURE18);
            this.webgl_constants.insert("TEXTURE19", GL_TEXTURE19);
            this.webgl_constants.insert("TEXTURE2", GL_TEXTURE2);
            this.webgl_constants.insert("TEXTURE20", GL_TEXTURE20);
            this.webgl_constants.insert("TEXTURE21", GL_TEXTURE21);
            this.webgl_constants.insert("TEXTURE22", GL_TEXTURE22);
            this.webgl_constants.insert("TEXTURE23", GL_TEXTURE23);
            this.webgl_constants.insert("TEXTURE24", GL_TEXTURE24);
            this.webgl_constants.insert("TEXTURE25", GL_TEXTURE25);
            this.webgl_constants.insert("TEXTURE26", GL_TEXTURE26);
            this.webgl_constants.insert("TEXTURE27", GL_TEXTURE27);
            this.webgl_constants.insert("TEXTURE28", GL_TEXTURE28);
            this.webgl_constants.insert("TEXTURE29", GL_TEXTURE29);
            this.webgl_constants.insert("TEXTURE3", GL_TEXTURE3);
            this.webgl_constants.insert("TEXTURE30", GL_TEXTURE30);
            this.webgl_constants.insert("TEXTURE31", GL_TEXTURE31);
            this.webgl_constants.insert("TEXTURE4", GL_TEXTURE4);
            this.webgl_constants.insert("TEXTURE5", GL_TEXTURE5);
            this.webgl_constants.insert("TEXTURE6", GL_TEXTURE6);
            this.webgl_constants.insert("TEXTURE7", GL_TEXTURE7);
            this.webgl_constants.insert("TEXTURE8", GL_TEXTURE8);
            this.webgl_constants.insert("TEXTURE9", GL_TEXTURE9);
            this.webgl_constants.insert("TEXTURE_2D", GL_TEXTURE_2D);
            this.webgl_constants.insert("TEXTURE_BINDING_2D", GL_TEXTURE_BINDING_2D);
            this.webgl_constants.insert("TEXTURE_BINDING_CUBE_MAP", GL_TEXTURE_BINDING_CUBE_MAP);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP", GL_TEXTURE_CUBE_MAP);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP_NEGATIVE_X", GL_TEXTURE_CUBE_MAP_NEGATIVE_X);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP_NEGATIVE_Y", GL_TEXTURE_CUBE_MAP_NEGATIVE_Y);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP_NEGATIVE_Z", GL_TEXTURE_CUBE_MAP_NEGATIVE_Z);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP_POSITIVE_X", GL_TEXTURE_CUBE_MAP_POSITIVE_X);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP_POSITIVE_Y", GL_TEXTURE_CUBE_MAP_POSITIVE_Y);
            this.webgl_constants.insert("TEXTURE_CUBE_MAP_POSITIVE_Z", GL_TEXTURE_CUBE_MAP_POSITIVE_Z);
            this.webgl_constants.insert("TEXTURE_MAG_FILTER", GL_TEXTURE_MAG_FILTER);
            this.webgl_constants.insert("TEXTURE_MIN_FILTER", GL_TEXTURE_MIN_FILTER);
            this.webgl_constants.insert("TEXTURE_WRAP_S", GL_TEXTURE_WRAP_S);
            this.webgl_constants.insert("TEXTURE_WRAP_T", GL_TEXTURE_WRAP_T);
            this.webgl_constants.insert("TRIANGLES", GL_TRIANGLES);
            this.webgl_constants.insert("TRIANGLE_FAN", GL_TRIANGLE_FAN);
            this.webgl_constants.insert("TRIANGLE_STRIP", GL_TRIANGLE_STRIP);
            this.webgl_constants.insert("UNPACK_ALIGNMENT", GL_UNPACK_ALIGNMENT);
            this.webgl_constants.insert("UNSIGNED_BYTE", GL_UNSIGNED_BYTE);
            this.webgl_constants.insert("UNSIGNED_INT", GL_UNSIGNED_INT);
            this.webgl_constants.insert("UNSIGNED_SHORT", GL_UNSIGNED_SHORT);
            this.webgl_constants.insert("UNSIGNED_SHORT_4_4_4_4", GL_UNSIGNED_SHORT_4_4_4_4);
            this.webgl_constants.insert("UNSIGNED_SHORT_5_5_5_1", GL_UNSIGNED_SHORT_5_5_5_1);
            this.webgl_constants.insert("UNSIGNED_SHORT_5_6_5", GL_UNSIGNED_SHORT_5_6_5);
            this.webgl_constants.insert("VALIDATE_STATUS", GL_VALIDATE_STATUS);
            this.webgl_constants.insert("VENDOR", GL_VENDOR);
            this.webgl_constants.insert("VERSION", GL_VERSION);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_BUFFER_BINDING", GL_VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_ENABLED", GL_VERTEX_ATTRIB_ARRAY_ENABLED);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_NORMALIZED", GL_VERTEX_ATTRIB_ARRAY_NORMALIZED);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_POINTER", GL_VERTEX_ATTRIB_ARRAY_POINTER);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_SIZE", GL_VERTEX_ATTRIB_ARRAY_SIZE);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_STRIDE", GL_VERTEX_ATTRIB_ARRAY_STRIDE);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_TYPE", GL_VERTEX_ATTRIB_ARRAY_TYPE);
            this.webgl_constants.insert("VERTEX_SHADER", GL_VERTEX_SHADER);
            this.webgl_constants.insert("VIEWPORT", GL_VIEWPORT);
            this.webgl_constants.insert("ZERO", GL_ZERO);

            // ── WebGL2 constants ──────────────────────────────────────────────
            // Buffer usage hints (READ / COPY variants)
            this.webgl_constants.insert("STATIC_READ",                    GL_STATIC_READ);
            this.webgl_constants.insert("DYNAMIC_READ",                   GL_DYNAMIC_READ);
            this.webgl_constants.insert("STREAM_READ",                    GL_STREAM_READ);
            this.webgl_constants.insert("STATIC_COPY",                    GL_STATIC_COPY);
            this.webgl_constants.insert("DYNAMIC_COPY",                   GL_DYNAMIC_COPY);
            this.webgl_constants.insert("STREAM_COPY",                    GL_STREAM_COPY);
            // Buffer targets
            this.webgl_constants.insert("COPY_READ_BUFFER",               0x8F36); // GL_COPY_READ_BUFFER
            this.webgl_constants.insert("COPY_WRITE_BUFFER",              0x8F37); // GL_COPY_WRITE_BUFFER
            this.webgl_constants.insert("COPY_READ_BUFFER_BINDING",       GL_COPY_READ_BUFFER_BINDING);
            this.webgl_constants.insert("COPY_WRITE_BUFFER_BINDING",      GL_COPY_WRITE_BUFFER_BINDING);
            // Framebuffer targets
            this.webgl_constants.insert("READ_FRAMEBUFFER",               GL_READ_FRAMEBUFFER);
            this.webgl_constants.insert("DRAW_FRAMEBUFFER",               GL_DRAW_FRAMEBUFFER);
            this.webgl_constants.insert("READ_FRAMEBUFFER_BINDING",       GL_READ_FRAMEBUFFER_BINDING);
            this.webgl_constants.insert("DRAW_FRAMEBUFFER_BINDING",       GL_DRAW_FRAMEBUFFER_BINDING);
            this.webgl_constants.insert("READ_BUFFER",                    GL_READ_BUFFER);
            this.webgl_constants.insert("FRAMEBUFFER_DEFAULT",            GL_FRAMEBUFFER_DEFAULT);
            this.webgl_constants.insert("FRAMEBUFFER_INCOMPLETE_MULTISAMPLE", GL_FRAMEBUFFER_INCOMPLETE_MULTISAMPLE);
            this.webgl_constants.insert("RENDERBUFFER_SAMPLES",           GL_RENDERBUFFER_SAMPLES);
            // Framebuffer attachment queries
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_RED_SIZE",          GL_FRAMEBUFFER_ATTACHMENT_RED_SIZE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_GREEN_SIZE",        GL_FRAMEBUFFER_ATTACHMENT_GREEN_SIZE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_BLUE_SIZE",         GL_FRAMEBUFFER_ATTACHMENT_BLUE_SIZE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE",        GL_FRAMEBUFFER_ATTACHMENT_ALPHA_SIZE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_DEPTH_SIZE",        GL_FRAMEBUFFER_ATTACHMENT_DEPTH_SIZE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_STENCIL_SIZE",      GL_FRAMEBUFFER_ATTACHMENT_STENCIL_SIZE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING",    GL_FRAMEBUFFER_ATTACHMENT_COLOR_ENCODING);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE",    GL_FRAMEBUFFER_ATTACHMENT_COMPONENT_TYPE);
            this.webgl_constants.insert("FRAMEBUFFER_ATTACHMENT_TEXTURE_LAYER",     GL_FRAMEBUFFER_ATTACHMENT_TEXTURE_LAYER);
            // Color attachments 1–15
            this.webgl_constants.insert("COLOR_ATTACHMENT1",              GL_COLOR_ATTACHMENT1);
            this.webgl_constants.insert("COLOR_ATTACHMENT2",              GL_COLOR_ATTACHMENT2);
            this.webgl_constants.insert("COLOR_ATTACHMENT3",              GL_COLOR_ATTACHMENT3);
            this.webgl_constants.insert("COLOR_ATTACHMENT4",              GL_COLOR_ATTACHMENT4);
            this.webgl_constants.insert("COLOR_ATTACHMENT5",              GL_COLOR_ATTACHMENT5);
            this.webgl_constants.insert("COLOR_ATTACHMENT6",              GL_COLOR_ATTACHMENT6);
            this.webgl_constants.insert("COLOR_ATTACHMENT7",              GL_COLOR_ATTACHMENT7);
            this.webgl_constants.insert("COLOR_ATTACHMENT8",              GL_COLOR_ATTACHMENT8);
            this.webgl_constants.insert("COLOR_ATTACHMENT9",              GL_COLOR_ATTACHMENT9);
            this.webgl_constants.insert("COLOR_ATTACHMENT10",             GL_COLOR_ATTACHMENT10);
            this.webgl_constants.insert("COLOR_ATTACHMENT11",             GL_COLOR_ATTACHMENT11);
            this.webgl_constants.insert("COLOR_ATTACHMENT12",             GL_COLOR_ATTACHMENT12);
            this.webgl_constants.insert("COLOR_ATTACHMENT13",             GL_COLOR_ATTACHMENT13);
            this.webgl_constants.insert("COLOR_ATTACHMENT14",             GL_COLOR_ATTACHMENT14);
            this.webgl_constants.insert("COLOR_ATTACHMENT15",             GL_COLOR_ATTACHMENT15);
            // 3D / Array textures
            this.webgl_constants.insert("TEXTURE_3D",                    GL_TEXTURE_3D);
            this.webgl_constants.insert("TEXTURE_2D_ARRAY",              GL_TEXTURE_2D_ARRAY);
            this.webgl_constants.insert("TEXTURE_BINDING_3D",            GL_TEXTURE_BINDING_3D);
            this.webgl_constants.insert("TEXTURE_BINDING_2D_ARRAY",      GL_TEXTURE_BINDING_2D_ARRAY);
            this.webgl_constants.insert("TEXTURE_WRAP_R",                GL_TEXTURE_WRAP_R);
            this.webgl_constants.insert("TEXTURE_MIN_LOD",               GL_TEXTURE_MIN_LOD);
            this.webgl_constants.insert("TEXTURE_MAX_LOD",               GL_TEXTURE_MAX_LOD);
            this.webgl_constants.insert("TEXTURE_BASE_LEVEL",            GL_TEXTURE_BASE_LEVEL);
            this.webgl_constants.insert("TEXTURE_MAX_LEVEL",             GL_TEXTURE_MAX_LEVEL);
            this.webgl_constants.insert("TEXTURE_COMPARE_MODE",          GL_TEXTURE_COMPARE_MODE);
            this.webgl_constants.insert("TEXTURE_COMPARE_FUNC",          GL_TEXTURE_COMPARE_FUNC);
            this.webgl_constants.insert("COMPARE_REF_TO_TEXTURE",        GL_COMPARE_REF_TO_TEXTURE);
            this.webgl_constants.insert("TEXTURE_IMMUTABLE_FORMAT",      GL_TEXTURE_IMMUTABLE_FORMAT);
            this.webgl_constants.insert("TEXTURE_IMMUTABLE_LEVELS",      GL_TEXTURE_IMMUTABLE_LEVELS);
            // Uniform Buffer Objects
            this.webgl_constants.insert("UNIFORM_BUFFER",                GL_UNIFORM_BUFFER);
            this.webgl_constants.insert("UNIFORM_BUFFER_BINDING",        GL_UNIFORM_BUFFER_BINDING);
            this.webgl_constants.insert("UNIFORM_BUFFER_START",          GL_UNIFORM_BUFFER_START);
            this.webgl_constants.insert("UNIFORM_BUFFER_SIZE",           GL_UNIFORM_BUFFER_SIZE);
            this.webgl_constants.insert("UNIFORM_BUFFER_OFFSET_ALIGNMENT", GL_UNIFORM_BUFFER_OFFSET_ALIGNMENT);
            this.webgl_constants.insert("MAX_VERTEX_UNIFORM_BLOCKS",     GL_MAX_VERTEX_UNIFORM_BLOCKS);
            this.webgl_constants.insert("MAX_FRAGMENT_UNIFORM_BLOCKS",   GL_MAX_FRAGMENT_UNIFORM_BLOCKS);
            this.webgl_constants.insert("MAX_COMBINED_UNIFORM_BLOCKS",   GL_MAX_COMBINED_UNIFORM_BLOCKS);
            this.webgl_constants.insert("MAX_UNIFORM_BUFFER_BINDINGS",   GL_MAX_UNIFORM_BUFFER_BINDINGS);
            this.webgl_constants.insert("MAX_UNIFORM_BLOCK_SIZE",        GL_MAX_UNIFORM_BLOCK_SIZE);
            this.webgl_constants.insert("INVALID_INDEX",                 (int) GL_INVALID_INDEX);
            // Uniform block introspection
            this.webgl_constants.insert("ACTIVE_UNIFORM_BLOCKS",                        GL_ACTIVE_UNIFORM_BLOCKS);
            this.webgl_constants.insert("UNIFORM_TYPE",                                 GL_UNIFORM_TYPE);
            this.webgl_constants.insert("UNIFORM_SIZE",                                 GL_UNIFORM_SIZE);
            this.webgl_constants.insert("UNIFORM_BLOCK_INDEX",                          GL_UNIFORM_BLOCK_INDEX);
            this.webgl_constants.insert("UNIFORM_OFFSET",                               GL_UNIFORM_OFFSET);
            this.webgl_constants.insert("UNIFORM_ARRAY_STRIDE",                         GL_UNIFORM_ARRAY_STRIDE);
            this.webgl_constants.insert("UNIFORM_MATRIX_STRIDE",                        GL_UNIFORM_MATRIX_STRIDE);
            this.webgl_constants.insert("UNIFORM_IS_ROW_MAJOR",                         GL_UNIFORM_IS_ROW_MAJOR);
            this.webgl_constants.insert("UNIFORM_BLOCK_BINDING",                        GL_UNIFORM_BLOCK_BINDING);
            this.webgl_constants.insert("UNIFORM_BLOCK_DATA_SIZE",                      GL_UNIFORM_BLOCK_DATA_SIZE);
            this.webgl_constants.insert("UNIFORM_BLOCK_ACTIVE_UNIFORMS",                GL_UNIFORM_BLOCK_ACTIVE_UNIFORMS);
            this.webgl_constants.insert("UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES",         GL_UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES);
            this.webgl_constants.insert("UNIFORM_BLOCK_REFERENCED_BY_VERTEX_SHADER",    GL_UNIFORM_BLOCK_REFERENCED_BY_VERTEX_SHADER);
            this.webgl_constants.insert("UNIFORM_BLOCK_REFERENCED_BY_FRAGMENT_SHADER",  GL_UNIFORM_BLOCK_REFERENCED_BY_FRAGMENT_SHADER);
            // Transform Feedback
            this.webgl_constants.insert("TRANSFORM_FEEDBACK",            GL_TRANSFORM_FEEDBACK);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_BUFFER",     GL_TRANSFORM_FEEDBACK_BUFFER);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_BINDING",    GL_TRANSFORM_FEEDBACK_BINDING);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_ACTIVE",     GL_TRANSFORM_FEEDBACK_ACTIVE);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_PAUSED",     GL_TRANSFORM_FEEDBACK_PAUSED);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_BUFFER_BINDING", GL_TRANSFORM_FEEDBACK_BUFFER_BINDING);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_BUFFER_START", GL_TRANSFORM_FEEDBACK_BUFFER_START);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_BUFFER_SIZE",  GL_TRANSFORM_FEEDBACK_BUFFER_SIZE);
            this.webgl_constants.insert("SEPARATE_ATTRIBS",              GL_SEPARATE_ATTRIBS);
            this.webgl_constants.insert("INTERLEAVED_ATTRIBS",           GL_INTERLEAVED_ATTRIBS);
            this.webgl_constants.insert("MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS", GL_MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS);
            this.webgl_constants.insert("MAX_TRANSFORM_FEEDBACK_INTERLEAVED_COMPONENTS", GL_MAX_TRANSFORM_FEEDBACK_INTERLEAVED_COMPONENTS);
            this.webgl_constants.insert("MAX_TRANSFORM_FEEDBACK_SEPARATE_COMPONENTS",    GL_MAX_TRANSFORM_FEEDBACK_SEPARATE_COMPONENTS);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_VARYINGS",   GL_TRANSFORM_FEEDBACK_VARYINGS);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_BUFFER_MODE", GL_TRANSFORM_FEEDBACK_BUFFER_MODE);
            this.webgl_constants.insert("TRANSFORM_FEEDBACK_PRIMITIVES_WRITTEN", GL_TRANSFORM_FEEDBACK_PRIMITIVES_WRITTEN);
            // Sync objects
            this.webgl_constants.insert("SYNC_GPU_COMMANDS_COMPLETE",    GL_SYNC_GPU_COMMANDS_COMPLETE);
            this.webgl_constants.insert("SYNC_FLUSH_COMMANDS_BIT",       GL_SYNC_FLUSH_COMMANDS_BIT);
            this.webgl_constants.insert("SYNC_STATUS",                   GL_SYNC_STATUS);
            this.webgl_constants.insert("SYNC_CONDITION",                GL_SYNC_CONDITION);
            this.webgl_constants.insert("SYNC_FLAGS",                    GL_SYNC_FLAGS);
            this.webgl_constants.insert("SIGNALED",                      GL_SIGNALED);
            this.webgl_constants.insert("UNSIGNALED",                    GL_UNSIGNALED);
            this.webgl_constants.insert("ALREADY_SIGNALED",              GL_ALREADY_SIGNALED);
            this.webgl_constants.insert("TIMEOUT_EXPIRED",               GL_TIMEOUT_EXPIRED);
            this.webgl_constants.insert("CONDITION_SATISFIED",           GL_CONDITION_SATISFIED);
            this.webgl_constants.insert("WAIT_FAILED",                   GL_WAIT_FAILED);
            this.webgl_constants.insert("TIMEOUT_IGNORED",               (int) GL_TIMEOUT_IGNORED);
            // Vertex Array Objects
            this.webgl_constants.insert("VERTEX_ARRAY_BINDING",         GL_VERTEX_ARRAY_BINDING);
            // New data types
            this.webgl_constants.insert("HALF_FLOAT",                    GL_HALF_FLOAT);
            this.webgl_constants.insert("UNSIGNED_INT_2_10_10_10_REV",   GL_UNSIGNED_INT_2_10_10_10_REV);
            this.webgl_constants.insert("UNSIGNED_INT_10F_11F_11F_REV",  GL_UNSIGNED_INT_10F_11F_11F_REV);
            this.webgl_constants.insert("UNSIGNED_INT_5_9_9_9_REV",      GL_UNSIGNED_INT_5_9_9_9_REV);
            this.webgl_constants.insert("FLOAT_32_UNSIGNED_INT_24_8_REV", GL_FLOAT_32_UNSIGNED_INT_24_8_REV);
            this.webgl_constants.insert("UNSIGNED_INT_24_8",             GL_UNSIGNED_INT_24_8);
            // Integer types for vertex attribs
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_INTEGER",   GL_VERTEX_ATTRIB_ARRAY_INTEGER);
            this.webgl_constants.insert("VERTEX_ATTRIB_ARRAY_DIVISOR",   GL_VERTEX_ATTRIB_ARRAY_DIVISOR);
            // New shader types / uniforms
            this.webgl_constants.insert("INT_SAMPLER_2D",                GL_INT_SAMPLER_2D);
            this.webgl_constants.insert("INT_SAMPLER_3D",                GL_INT_SAMPLER_3D);
            this.webgl_constants.insert("INT_SAMPLER_CUBE",              GL_INT_SAMPLER_CUBE);
            this.webgl_constants.insert("INT_SAMPLER_2D_ARRAY",          GL_INT_SAMPLER_2D_ARRAY);
            this.webgl_constants.insert("UNSIGNED_INT_SAMPLER_2D",       GL_UNSIGNED_INT_SAMPLER_2D);
            this.webgl_constants.insert("UNSIGNED_INT_SAMPLER_3D",       GL_UNSIGNED_INT_SAMPLER_3D);
            this.webgl_constants.insert("UNSIGNED_INT_SAMPLER_CUBE",     GL_UNSIGNED_INT_SAMPLER_CUBE);
            this.webgl_constants.insert("UNSIGNED_INT_SAMPLER_2D_ARRAY", GL_UNSIGNED_INT_SAMPLER_2D_ARRAY);
            this.webgl_constants.insert("SAMPLER_3D",                    GL_SAMPLER_3D);
            this.webgl_constants.insert("SAMPLER_2D_SHADOW",             GL_SAMPLER_2D_SHADOW);
            this.webgl_constants.insert("SAMPLER_2D_ARRAY",              GL_SAMPLER_2D_ARRAY);
            this.webgl_constants.insert("SAMPLER_2D_ARRAY_SHADOW",       GL_SAMPLER_2D_ARRAY_SHADOW);
            this.webgl_constants.insert("SAMPLER_CUBE_SHADOW",           GL_SAMPLER_CUBE_SHADOW);
            this.webgl_constants.insert("FLOAT_MAT2x3",                  0x8B65); // GL_FLOAT_MAT2x3
            this.webgl_constants.insert("FLOAT_MAT2x4",                  0x8B66); // GL_FLOAT_MAT2x4
            this.webgl_constants.insert("FLOAT_MAT3x2",                  0x8B67); // GL_FLOAT_MAT3x2
            this.webgl_constants.insert("FLOAT_MAT3x4",                  0x8B68); // GL_FLOAT_MAT3x4
            this.webgl_constants.insert("FLOAT_MAT4x2",                  0x8B69); // GL_FLOAT_MAT4x2
            this.webgl_constants.insert("FLOAT_MAT4x3",                  0x8B6A); // GL_FLOAT_MAT4x3
            this.webgl_constants.insert("UNSIGNED_INT",                  GL_UNSIGNED_INT);
            this.webgl_constants.insert("UNSIGNED_INT_VEC2",             GL_UNSIGNED_INT_VEC2);
            this.webgl_constants.insert("UNSIGNED_INT_VEC3",             GL_UNSIGNED_INT_VEC3);
            this.webgl_constants.insert("UNSIGNED_INT_VEC4",             GL_UNSIGNED_INT_VEC4);
            // Sized internal formats
            this.webgl_constants.insert("R8",                            GL_R8);
            this.webgl_constants.insert("RG8",                           GL_RG8);
            this.webgl_constants.insert("RGB8",                          GL_RGB8);
            this.webgl_constants.insert("RGB565",                        GL_RGB565);
            this.webgl_constants.insert("RGBA8",                         GL_RGBA8);
            this.webgl_constants.insert("RGB10_A2",                      GL_RGB10_A2);
            this.webgl_constants.insert("RGBA4",                         GL_RGBA4);
            this.webgl_constants.insert("RGB5_A1",                       GL_RGB5_A1);
            // The 1- and 2-channel half-float formats are as load-bearing as the
            // 3- and 4-channel ones: three.js' PMREM generator asks for RG16F
            // (a 16x16 RG/HALF_FLOAT texture) while building an environment map.
            // A consumer reads these off the context, so a MISSING one is not a
            // missing feature — it is `undefined` passed straight to
            // texStorage2D, which answers GL_INVALID_ENUM, leaves the texture
            // without storage, and makes every later texSubImage2D/draw against
            // it GL_INVALID_OPERATION. Nothing throws: the environment map came
            // out all zeros and an unlit LDraw model rendered pure black.
            this.webgl_constants.insert("R16F",                          GL_R16F);
            this.webgl_constants.insert("RG16F",                         GL_RG16F);
            this.webgl_constants.insert("RGB16F",                        GL_RGB16F);
            this.webgl_constants.insert("RGBA16F",                       GL_RGBA16F);
            this.webgl_constants.insert("R32F",                          GL_R32F);
            this.webgl_constants.insert("RG32F",                         GL_RG32F);
            this.webgl_constants.insert("RGB32F",                        GL_RGB32F);
            this.webgl_constants.insert("RGBA32F",                       GL_RGBA32F);
            this.webgl_constants.insert("R8I",                           GL_R8I);
            this.webgl_constants.insert("R8UI",                          GL_R8UI);
            this.webgl_constants.insert("R16I",                          GL_R16I);
            this.webgl_constants.insert("R16UI",                         GL_R16UI);
            this.webgl_constants.insert("R32I",                          GL_R32I);
            this.webgl_constants.insert("R32UI",                         GL_R32UI);
            this.webgl_constants.insert("RG8I",                          GL_RG8I);
            this.webgl_constants.insert("RG8UI",                         GL_RG8UI);
            this.webgl_constants.insert("RG16I",                         GL_RG16I);
            this.webgl_constants.insert("RG16UI",                        GL_RG16UI);
            this.webgl_constants.insert("RG32I",                         GL_RG32I);
            this.webgl_constants.insert("RG32UI",                        GL_RG32UI);
            this.webgl_constants.insert("RGBA8I",                        GL_RGBA8I);
            this.webgl_constants.insert("RGBA8UI",                       GL_RGBA8UI);
            this.webgl_constants.insert("RGB8I",                         GL_RGB8I);
            this.webgl_constants.insert("RGB8UI",                        GL_RGB8UI);
            this.webgl_constants.insert("RGBA16I",                       GL_RGBA16I);
            this.webgl_constants.insert("RGBA16UI",                      GL_RGBA16UI);
            this.webgl_constants.insert("RGB16I",                        GL_RGB16I);
            this.webgl_constants.insert("RGB16UI",                       GL_RGB16UI);
            this.webgl_constants.insert("RGBA32I",                       GL_RGBA32I);
            this.webgl_constants.insert("RGBA32UI",                      GL_RGBA32UI);
            this.webgl_constants.insert("RGB32I",                        GL_RGB32I);
            this.webgl_constants.insert("RGB32UI",                       GL_RGB32UI);
            this.webgl_constants.insert("RGB10_A2UI",                    GL_RGB10_A2UI);
            this.webgl_constants.insert("R8_SNORM",                      GL_R8_SNORM);
            this.webgl_constants.insert("RG8_SNORM",                     GL_RG8_SNORM);
            this.webgl_constants.insert("RGB8_SNORM",                    GL_RGB8_SNORM);
            this.webgl_constants.insert("RGBA8_SNORM",                   GL_RGBA8_SNORM);
            this.webgl_constants.insert("R11F_G11F_B10F",                GL_R11F_G11F_B10F);
            this.webgl_constants.insert("RGB9_E5",                       GL_RGB9_E5);
            this.webgl_constants.insert("SRGB8",                         GL_SRGB8);
            this.webgl_constants.insert("SRGB8_ALPHA8",                  GL_SRGB8_ALPHA8);
            this.webgl_constants.insert("DEPTH_COMPONENT24",             GL_DEPTH_COMPONENT24);
            this.webgl_constants.insert("DEPTH_COMPONENT32F",            GL_DEPTH_COMPONENT32F);
            this.webgl_constants.insert("DEPTH24_STENCIL8",              GL_DEPTH24_STENCIL8);
            this.webgl_constants.insert("DEPTH32F_STENCIL8",             GL_DEPTH32F_STENCIL8);
            // New pixel formats
            this.webgl_constants.insert("RED",                           GL_RED);
            this.webgl_constants.insert("RG",                            GL_RG);
            this.webgl_constants.insert("RGBA_INTEGER",                  GL_RGBA_INTEGER);
            this.webgl_constants.insert("RGB_INTEGER",                   GL_RGB_INTEGER);
            this.webgl_constants.insert("RG_INTEGER",                    GL_RG_INTEGER);
            this.webgl_constants.insert("RED_INTEGER",                   GL_RED_INTEGER);
            // Pixel Buffer Objects
            this.webgl_constants.insert("PIXEL_PACK_BUFFER",              GL_PIXEL_PACK_BUFFER);
            this.webgl_constants.insert("PIXEL_PACK_BUFFER_BINDING",      GL_PIXEL_PACK_BUFFER_BINDING);
            this.webgl_constants.insert("PIXEL_UNPACK_BUFFER",            GL_PIXEL_UNPACK_BUFFER);
            this.webgl_constants.insert("PIXEL_UNPACK_BUFFER_BINDING",    GL_PIXEL_UNPACK_BUFFER_BINDING);
            // MAX limits
            this.webgl_constants.insert("MAX_ARRAY_TEXTURE_LAYERS",      GL_MAX_ARRAY_TEXTURE_LAYERS);
            this.webgl_constants.insert("MAX_3D_TEXTURE_SIZE",           GL_MAX_3D_TEXTURE_SIZE);
            this.webgl_constants.insert("MAX_DRAW_BUFFERS",              GL_MAX_DRAW_BUFFERS);
            this.webgl_constants.insert("MAX_COLOR_ATTACHMENTS",         GL_MAX_COLOR_ATTACHMENTS);
            this.webgl_constants.insert("MAX_SAMPLES",                   GL_MAX_SAMPLES);
            this.webgl_constants.insert("MAX_CLIENT_WAIT_TIMEOUT_WEBGL", 0x9247);
            this.webgl_constants.insert("MAX_ELEMENT_INDEX",             GL_MAX_ELEMENT_INDEX);
            this.webgl_constants.insert("MAX_FRAGMENT_INPUT_COMPONENTS", GL_MAX_FRAGMENT_INPUT_COMPONENTS);
            this.webgl_constants.insert("MAX_VERTEX_OUTPUT_COMPONENTS",  GL_MAX_VERTEX_OUTPUT_COMPONENTS);
            this.webgl_constants.insert("MAX_PROGRAM_TEXEL_OFFSET",      GL_MAX_PROGRAM_TEXEL_OFFSET);
            this.webgl_constants.insert("MIN_PROGRAM_TEXEL_OFFSET",      GL_MIN_PROGRAM_TEXEL_OFFSET);
            this.webgl_constants.insert("MAX_SERVER_WAIT_TIMEOUT",       GL_MAX_SERVER_WAIT_TIMEOUT);
            this.webgl_constants.insert("MAX_TEXTURE_LOD_BIAS",          GL_MAX_TEXTURE_LOD_BIAS);
            this.webgl_constants.insert("MAX_ELEMENTS_VERTICES",        GL_MAX_ELEMENTS_VERTICES);
            this.webgl_constants.insert("MAX_ELEMENTS_INDICES",         GL_MAX_ELEMENTS_INDICES);
            this.webgl_constants.insert("MAX_VERTEX_UNIFORM_COMPONENTS",     GL_MAX_VERTEX_UNIFORM_COMPONENTS);
            this.webgl_constants.insert("MAX_FRAGMENT_UNIFORM_COMPONENTS",   GL_MAX_FRAGMENT_UNIFORM_COMPONENTS);
            this.webgl_constants.insert("MAX_VARYING_COMPONENTS",            GL_MAX_VARYING_COMPONENTS);
            this.webgl_constants.insert("MAX_COMBINED_FRAGMENT_UNIFORM_COMPONENTS", GL_MAX_COMBINED_FRAGMENT_UNIFORM_COMPONENTS);
            this.webgl_constants.insert("MAX_COMBINED_VERTEX_UNIFORM_COMPONENTS",   GL_MAX_COMBINED_VERTEX_UNIFORM_COMPONENTS);
            // Blend equations (WebGL2 adds MIN/MAX)
            this.webgl_constants.insert("MIN",                           GL_MIN);
            this.webgl_constants.insert("MAX",                           GL_MAX);
            // Internal format classification
            this.webgl_constants.insert("SIGNED_NORMALIZED",             GL_SIGNED_NORMALIZED);
            this.webgl_constants.insert("UNSIGNED_NORMALIZED",           GL_UNSIGNED_NORMALIZED);
            this.webgl_constants.insert("SRGB",                          GL_SRGB);
            // Clear buffer targets
            this.webgl_constants.insert("COLOR",                         GL_COLOR);
            this.webgl_constants.insert("DEPTH",                         GL_DEPTH);
            this.webgl_constants.insert("STENCIL",                       GL_STENCIL);
            // Sampler objects
            this.webgl_constants.insert("SAMPLER_BINDING",               GL_SAMPLER_BINDING);
            // Misc WebGL2
            this.webgl_constants.insert("CURRENT_QUERY",                 GL_CURRENT_QUERY);
            this.webgl_constants.insert("SYNC_FENCE",                    GL_SYNC_FENCE);
            this.webgl_constants.insert("QUERY_RESULT",                  GL_QUERY_RESULT);
            this.webgl_constants.insert("QUERY_RESULT_AVAILABLE",        GL_QUERY_RESULT_AVAILABLE);
            this.webgl_constants.insert("ANY_SAMPLES_PASSED",            GL_ANY_SAMPLES_PASSED);
            this.webgl_constants.insert("ANY_SAMPLES_PASSED_CONSERVATIVE", GL_ANY_SAMPLES_PASSED_CONSERVATIVE);
            this.webgl_constants.insert("PRIMITIVE_RESTART_FIXED_INDEX", GL_PRIMITIVE_RESTART_FIXED_INDEX);
            this.webgl_constants.insert("RASTERIZER_DISCARD",            GL_RASTERIZER_DISCARD);
            this.webgl_constants.insert("OBJECT_TYPE",                   GL_OBJECT_TYPE);
            this.webgl_constants.insert("PACK_ROW_LENGTH",               GL_PACK_ROW_LENGTH);
            this.webgl_constants.insert("PACK_SKIP_PIXELS",              GL_PACK_SKIP_PIXELS);
            this.webgl_constants.insert("PACK_SKIP_ROWS",                GL_PACK_SKIP_ROWS);
            this.webgl_constants.insert("UNPACK_ROW_LENGTH",             GL_UNPACK_ROW_LENGTH);
            this.webgl_constants.insert("UNPACK_IMAGE_HEIGHT",           GL_UNPACK_IMAGE_HEIGHT);
            this.webgl_constants.insert("UNPACK_SKIP_PIXELS",            GL_UNPACK_SKIP_PIXELS);
            this.webgl_constants.insert("UNPACK_SKIP_ROWS",              GL_UNPACK_SKIP_ROWS);
            this.webgl_constants.insert("UNPACK_SKIP_IMAGES",            GL_UNPACK_SKIP_IMAGES);
            this.webgl_constants.insert("FRAGMENT_SHADER_DERIVATIVE_HINT", GL_FRAGMENT_SHADER_DERIVATIVE_HINT);
            this.webgl_constants.insert("SAMPLE_ALPHA_TO_ONE",           GL_SAMPLE_ALPHA_TO_ONE);
            this.webgl_constants.insert("SYNC_OBJECT_APPLE",             0x8A53);
        }

        /**
         * The first statement of every public method that calls GL.
         *
         * GTK shares buffers, textures and programs between its contexts, but
         * vertex arrays, framebuffers and all state belong to one. A call that
         * reaches another context raises no error: it makes the object in the
         * wrong place, and nothing is drawn with it from then on. GTK changes the
         * current context between any two calls, whenever it frees a texture or
         * draws another area.
         */
        internal void useOwnContext() {
            if (own_context != null && Gdk.GLContext.get_current() != own_context) {
                own_context.make_current();
            }
        }

        public HashTable<string, int> get_webgl_constants()  {
            return this.webgl_constants;
        }

        public void _vertexAttribDivisor(uint index, uint divisor) {
            useOwnContext();
            glVertexAttribDivisor(index, divisor);
        }

        public void activeTexture(int texture) {
            useOwnContext();
            glActiveTexture(texture);
        }

        public void attachShader(/*WebGLProgram*/ uint program, /*WebGLShader*/ uint shader) {
            useOwnContext();
            glAttachShader(program, shader);
        }
        
        public void bindAttribLocation(/*WebGLProgram*/ uint program, uint index, string name) {
            useOwnContext();
            glBindAttribLocation(program, index, name);
        }
        
        public void bindBuffer(uint target, /*WebGLBuffer*/ uint buffer) {
            useOwnContext();
            glBindBuffer( target, buffer);
        }

        public void bindFramebuffer(int target, /*WebGLFramebuffer*/ uint framebuffer) {
            useOwnContext();
            glBindFramebuffer(target, framebuffer);
        }

        public void bindRenderbuffer(int target, /*WebGLFramebuffer*/ uint renderbuffer) {
            useOwnContext();
            glBindRenderbuffer(target, renderbuffer);
        }

        public void bindTexture(int target, /*WebGLTexture*/ uint texture) {
            useOwnContext();
            glBindTexture(target, texture);
        }

        public void blendColor(float red, float green, float blue, float alpha) {
            useOwnContext();
            glBlendColor(red, green, blue, alpha);
        }

        public void blendEquation(int mode) {
            useOwnContext();
            glBlendEquation(mode);
        }

        public void blendEquationSeparate(int modeRGB, int modeAlpha) {
            useOwnContext();
            glBlendEquationSeparate(modeRGB, modeAlpha);
        }

        public void blendFunc(int sfactor, int dfactor) {
            useOwnContext();
            glBlendFunc(sfactor, dfactor);
        }

        public void blendFuncSeparate(int srcRGB, int dstRGB, int srcAlpha, int dstAlpha) {
            useOwnContext();
            glBlendFuncSeparate(srcRGB, dstRGB, srcAlpha, dstAlpha);
        }

        public uint checkFramebufferStatus(uint target) {
            useOwnContext();
            return glCheckFramebufferStatus(target);
        }

        public void clear(uint mask) {
            useOwnContext();
            glClear(mask);
        }

        public void clearColor(float red, float green, float blue, float alpha) {
            useOwnContext();
            glClearColor(red, green, blue, alpha);
        }

        public void clearDepth(float depth) {
            useOwnContext();
            glClearDepthf(depth);
        }

        public void clearStencil(int s) {
            useOwnContext();
            glClearStencil(s);
        }

        public void colorMask(bool red, bool green, bool blue, bool alpha) {
            useOwnContext();
            glColorMask((uint8) red, (uint8) green, (uint8) blue, (uint8) alpha);
        }

        public void compileShader(/*WebGLShader*/ uint shader) {
            useOwnContext();
            glCompileShader(shader);
        }

        public void copyTexImage2D(int target, int level, int internalFormat, int x, int y, int width, int height, int border) {
            useOwnContext();
            glCopyTexImage2D(target, level, internalFormat, x, y, width, height, border);
        }

        public void copyTexSubImage2D(int target, int level, int xoffset, int yoffset, int x, int y, int width, int height) {
            useOwnContext();
            glCopyTexSubImage2D(target, level, xoffset, yoffset, x, y, width, height);
        }

        public /*WebGLBuffer*/ uint createBuffer() {
            useOwnContext();
            uint[] buffers = new uint[1]; 
            glGenBuffers(1, buffers);
            return buffers[0];
        }

        public /*WebGLFramebuffer*/ uint createFramebuffer() {
            useOwnContext();
            uint[] frameBuffers = new uint[1]; 
            glGenFramebuffers(1, frameBuffers);
            return frameBuffers[0];
        }

        public /*WebGLProgram*/ uint createProgram() {
            useOwnContext();
            return glCreateProgram();
        }

        public /*WebGLFramebuffer*/ uint createRenderbuffer() {
            useOwnContext();
            /*WebGLFramebuffer*/ uint[] renderbuffer = new uint[1];
            glGenRenderbuffers(1, renderbuffer);
            return renderbuffer[0];
        }

        public uint createShader(int type) {
            useOwnContext();
            return glCreateShader(type);
        }

        public /*WebGLTexture*/ uint createTexture() {
            useOwnContext();
            // https://github.com/smx-smx/openSage/blob/518dc958156acf2f8bf58f29a35bd2aa89fd1355/src/GLEventHandler.vala#L20
            /*WebGLTexture*/ uint[] textures = new uint[1];
            glGenTextures(1, textures);
            return textures[0];
        }

        public void cullFace(int mode) {
            useOwnContext();
            glCullFace(mode);
        }

        public void deleteBuffer(/*WebGLBuffer*/ uint buffer) {
            useOwnContext();
            uint[] buffers = new uint[1]{buffer};
            glDeleteBuffers(1, buffers);
        }

        public void deleteFramebuffer(/*WebGLFramebuffer*/ uint framebuffer) {
            useOwnContext();
            uint[] framebuffers = new uint[1]{framebuffer};
            glDeleteFramebuffers(1, framebuffers);
        }

        public void deleteProgram(/*WebGLProgram*/ uint program) {
            useOwnContext();
            glDeleteProgram(program);
        }

        public void deleteRenderbuffer(/*WebGLFramebuffer*/ uint renderbuffer) {
            useOwnContext();
            uint[] renderbuffers = new uint[1]{renderbuffer};
            glDeleteRenderbuffers(1, renderbuffers);
        }

        public void deleteShader(/*WebGLShader*/ uint shader) {
            useOwnContext();
            glDeleteShader(shader);
        }

        public void deleteTexture(/*WebGLTexture*/ uint texture) {
            useOwnContext();
            uint[] textures = new uint[1]{texture};
            glDeleteTextures(1, textures);
        }

        public void depthFunc(int func) {
            useOwnContext();
            glDepthFunc(func);
        }

        public void depthMask(bool flag) {
            useOwnContext();
            glDepthMask((GLboolean) flag);
        }

        public void depthRange(float zNear, float zFar) {
            useOwnContext();
            glDepthRangef(zNear, zFar);
        }

        //  public void destroy() {
        //      dispose();
        //  }

        public void detachShader(/*WebGLProgram*/ uint program, /*WebGLShader*/ uint shader) {
            useOwnContext();
            glDetachShader(program, shader);
        }

        public void disable(int cap) {
            useOwnContext();
            if (refuseRestartFixedIndex(cap)) {
                return;
            }
            glDisable(cap);
        }

        /**
         * Refuse `Enable`/`Disable` of `GL_PRIMITIVE_RESTART_FIXED_INDEX`.
         *
         * WebGL 2.0 "behaves as though this state were always enabled" and
         * removes the way a consumer would change it: the state is not supported
         * at all, and an enum a context does not support is `INVALID_ENUM`. That
         * is a WebGL rule, so it belongs HERE and not in the WebGL 2 context —
         * WebGL 1.0 has no such enum either.
         *
         * Leaving the call to the driver answers the question on the hosts that
         * happen to reject the enum and not on the ones that do not, and the ones
         * that do not are exactly the ones where the state would then be a
         * consumer's to switch off: GLES 3.x and desktop GL 4.3 both take it, and
         * a consumer that disabled it would silently lose WebGL 2.0's
         * always-on restart while this layer's own emulation kept supplying it.
         *
         * @return true when the call was refused and must not reach GL
         */
        private bool refuseRestartFixedIndex(int cap) {
            if (cap != GL_PRIMITIVE_RESTART_FIXED_INDEX) {
                return false;
            }
            setError(GL_INVALID_ENUM);
            return true;
        }

        public void disableVertexAttribArray(uint index) {
            useOwnContext();
            glDisableVertexAttribArray(index);
        }

        public void drawArrays(int mode, int first, int count) {
            useOwnContext();
            glDrawArrays(mode, first, count);
        }

        public void _drawArraysInstanced(int mode, int first, int count, int instancecount) {
            useOwnContext();
            glDrawArraysInstanced(mode, first, count, instancecount);
        }

        public void drawElements(int mode, int count, int type, long offset) {
            useOwnContext();
            beforeIndexedDraw(type);
            glDrawElements(mode, count, type, (void*) offset);
        }

        public void _drawElementsInstanced(int mode, int count, int type, long offset, int instancecount) {
            useOwnContext();
            beforeIndexedDraw(type);
            glDrawElementsInstanced(mode, count, type, (void*) offset, instancecount);
        }

        /**
         * State that WebGL 2.0 adds to an INDEXED draw, applied per call because
         * the value depends on the element type.
         *
         * EMPTY HERE, and that is not a stub. WebGL 1.0 has no primitive
         * restart at all, so giving the base the WebGL 2.0 behaviour would
         * silently truncate every WebGL 1.0 strip that happens to contain the
         * largest value its element type can carry — and 0xFFFF is a perfectly
         * legal vertex index there. Only {@link WebGL2RenderingContext} overrides
         * it, and overriding is why the base cannot simply do the work inline:
         * these draw entry points are reached through the typelib on an object
         * whose class is `WebGL2RenderingContext`, so a subclass body is the only
         * shape that dispatches.
         *
         * @param elementType the `type` argument of the draw about to be issued
         */
        protected virtual void beforeIndexedDraw(int elementType) {
        }

        public void enable(int cap) {
            useOwnContext();
            if (refuseRestartFixedIndex(cap)) {
                return;
            }
            glEnable(cap);
        }

        public void enableVertexAttribArray(uint index) {
            useOwnContext();
            glEnableVertexAttribArray(index);
        }

        public void finish() {
            useOwnContext();
            glFinish();
        }

        public void flush() {
            useOwnContext();
            glFlush();
        }

        public void framebufferRenderbuffer(int target, int attachment, int renderbufferTarget, /*WebGLFramebuffer*/ uint renderbuffer) {
            useOwnContext();
            glFramebufferRenderbuffer(target, attachment, renderbufferTarget, renderbuffer);
        }

        public void framebufferTexture2D(int target, int attachment, int textarget, /*WebGLTexture*/ uint texture, int level) {
            useOwnContext();
            glFramebufferTexture2D(target, attachment, textarget, texture, level);
        }

        public void frontFace(int mode) {
            useOwnContext();
            glFrontFace(mode);
        }

        public void generateMipmap(int target) {
            useOwnContext();
            glGenerateMipmap(target);
        }

        public WebGLActiveInfo getActiveAttrib(/*WebGLProgram*/ uint program, uint index) {
            useOwnContext();
            int[] bufSize = new int[1];
            GLsizei[] bufLength = new GLsizei[1];
            int[] size = new int[1];
            GLenum[] type = new GLenum[1];

            glGetProgramiv(program, GL_ACTIVE_ATTRIBUTE_MAX_LENGTH, bufSize);
            uint8[] name = new uint8[bufSize[0] + 1];
            glGetActiveAttrib(program, index, bufSize[0], bufLength, size, type, name);

            var res = WebGLActiveInfo() {
                name = (string) name,
                size = size[0],
                type = (int) type[0],
            };

            return res;
        }

        public WebGLActiveInfo getActiveUniform(/*WebGLProgram*/ uint program, uint index)
        {
            useOwnContext();
            int[] bufSize = new int[1];
            GLsizei[] bufLength = new GLsizei[1];
            int[] size = new int[1];
            GLenum[] type = new GLenum[1];

            glGetProgramiv(program, GL_ACTIVE_UNIFORM_MAX_LENGTH, bufSize);
            GLubyte[] name = new GLubyte[bufSize[0] + 1];
            glGetActiveUniform(program, index, bufSize[0], bufLength, size, type, name);

            var res = WebGLActiveInfo() {
                name = (string) name,
                size = size[0],
                type = (int) type[0],
            };

            return res;
        }

        public /*WebGLShader*/ uint[] getAttachedShaders(/*WebGLProgram*/ uint program) {
            useOwnContext();
            int[] bufSize = new int[1];
            // TODO
            GLsizei[] bufLength = new GLsizei[1];

            glGetProgramiv(program, GL_ATTACHED_SHADERS, bufSize);
            GLuint[] buf = new GLuint[bufSize[0] + 1]; //  malloc((bufSize + 1) * sizeof(GLuint));
            glGetAttachedShaders(program, bufSize[0], bufLength, buf);

            if (bufLength[0] < bufSize[0]) {
                buf.resize(bufLength[0] + 1);
            }
            buf[bufLength[0]] = 0;
            return buf;
        }

        public int getAttribLocation(/*WebGLProgram*/ uint program, string name) {
            useOwnContext();
            return glGetAttribLocation(program, name);
        }

        public int[] getBufferParameteriv(int target, int pname) {
            useOwnContext();
            int[] result = new int[1];
            glGetBufferParameteriv(target, pname, result);
            return result;
        }

        public int getError() {
            useOwnContext();
            GLenum error = glGetError();
            if (this.lastError != GL_NO_ERROR) {
              error = lastError;
            }
            lastError = GL_NO_ERROR;
            return (int) error;
        }

        // https://github.com/stackgl/headless-gl/blob/ce1c08c0ef0c31d8c308cb828fd2f172c0bf5084/src/native/webgl.cc#L164
        public void setError(int error) {
            if (error == GL_NO_ERROR || this.lastError != GL_NO_ERROR) {
                return;
            }
            GLenum prevError = this.getError();
            if (prevError == GL_NO_ERROR) {
                lastError = error;
            }
        }

        public int getFramebufferAttachmentParameter(
            int target,
            int attachment,
            int pname)
        {
            useOwnContext();
            int[] result = new int[1];
            glGetFramebufferAttachmentParameteriv(target, attachment, pname, result);
            return result[0];
        }

        // Credits
        // * https://github.com/stackgl/headless-gl/blob/ce1c08c0ef0c31d8c308cb828fd2f172c0bf5084/src/native/webgl.cc#L1745
        // * https://github.com/mikeseven/node-webgl/blob/a918e74acc7860db1bb63029934e8f54a2730ce2/src/webgl.cc#L1502
        public Variant getParameterx(int pname) {
            useOwnContext();
            switch(pname) {
                case UNPACK_FLIP_Y_WEBGL: {
                    return new Variant("b", unpack_flip_y);
                }
                
                case UNPACK_PREMULTIPLY_ALPHA_WEBGL: {
                    return new Variant("b", unpack_premultiply_alpha);
                }
            
                case UNPACK_COLORSPACE_CONVERSION_WEBGL: {
                    return new Variant("i", unpack_colorspace_conversion);
                }

                case GL_BLEND:
                case GL_CULL_FACE:
                case GL_DEPTH_TEST:
                case GL_DEPTH_WRITEMASK:
                case GL_DITHER:
                case GL_POLYGON_OFFSET_FILL:
                case GL_SAMPLE_COVERAGE_INVERT:
                case GL_SCISSOR_TEST:
                case GL_STENCIL_TEST:
                {
                    GLboolean[] params = new GLboolean[1];
                    glGetBooleanv(pname, params);
                    return new Variant("b", (bool) params[0]);
                }
            
                case GL_DEPTH_CLEAR_VALUE:
                case GL_LINE_WIDTH:
                case GL_POLYGON_OFFSET_FACTOR:
                case GL_POLYGON_OFFSET_UNITS:
                case GL_SAMPLE_COVERAGE_VALUE:
                case MAX_TEXTURE_MAX_ANISOTROPY_EXT:
                {
                    float[] params = new float[1];
                    glGetFloatv(pname, params);
                    return new Variant("f", (float) params[0]);
                }
            
                case GL_RENDERER:
                case GL_SHADING_LANGUAGE_VERSION:
                case GL_VENDOR:
                case GL_VERSION:
                case GL_EXTENSIONS:
                {
                    // Through `getString`, not `glGetString` — a `Variant("s", …)`
                    // built from a NULL is the same crash `getSupportedExtensions`
                    // had, and `GL_EXTENSIONS` is precisely the name that returns
                    // NULL in a core profile. One guarded call site, not two.
                    return new Variant("s", getString(pname));
                }
            
                case GL_MAX_VIEWPORT_DIMS:
                {
                    int[] params = new int[2];
                    glGetIntegerv(pname, params);
                    return new Variant("ai", (int[]) params);
                }
            
                case GL_SCISSOR_BOX:
                case GL_VIEWPORT:
                {
                    int[] params = new int[4];
                    glGetIntegerv(pname, params);
                    return new Variant("ai", (int[]) params);
                }
            
                case GL_ALIASED_LINE_WIDTH_RANGE:
                case GL_ALIASED_POINT_SIZE_RANGE:
                case GL_DEPTH_RANGE:
                {
                    float[] params = new float[2];
                    glGetFloatv(pname, params);
                    return new Variant("af", (float[]) params);
                }
            
                case GL_BLEND_COLOR:
                case GL_COLOR_CLEAR_VALUE:
                {
                    float[] params = new float[4];
                    glGetFloatv(pname, params);        
                    return new Variant("af", (float[]) params);
                }
            
                case GL_COLOR_WRITEMASK:
                {
                    GLboolean[] params = new GLboolean[4];
                    glGetBooleanv(pname, params);
                    return new Variant("ab", (bool[]) params);
                }
            
                default:
                {
                    int[] params = new int[1];
                    glGetIntegerv(pname, params);
                    return new Variant("i", (int) params[0]);
                }
            }
        }

        public bool getParameterb(int pname) {
            useOwnContext();
            GLboolean[] result = new GLboolean[1];
            glGetBooleanv(pname, result);
            return (bool) result[0];
        }

        public bool[] getParameterbv(int pname, int resultSize) {
            useOwnContext();
            GLboolean[] data = new GLboolean[resultSize];
            glGetBooleanv(pname, data);
            return (bool[]) data;
        }

        public float getParameterf(int pname) {
            useOwnContext();
            float[] data = new float[1];
            glGetFloatv(pname, data);
            return data[0];
        }

        public float[] getParameterfv(int pname, int resultSize) {
            useOwnContext();
            float[] data = new float[resultSize];
            glGetFloatv(pname, data);
            return data;
        }

        public int getParameteri(int pname) {
            useOwnContext();
            int[] data = new int[1];
            glGetIntegerv(pname, data);
            return data[0];
        }

        public int[] getParameteriv(int pname, int resultSize) {
            useOwnContext();
            // gpointer data = malloc(resultSize);
            int[] data = new int[resultSize];
            glGetIntegerv(pname, data);
            return data;
        }

        public string getProgramInfoLog(/*WebGLProgram*/ uint program) {
            useOwnContext();
            GL.GLint[] params = new GL.GLint[1];
            // TODO bufLength shoult not be an array?!
            GLsizei[] bufLength = new GLsizei[1];
            glGetProgramiv(program, GL_INFO_LOG_LENGTH, params);
            int bufSize = params[0];
            GLubyte[] infoLog = new GLubyte[bufSize + 1];
            glGetProgramInfoLog(program, bufSize, bufLength, infoLog);
            if (bufLength[0] < bufSize) {
                infoLog.resize(bufLength[0] + 1);
            }
            infoLog[bufLength[0]] = 0;
            return (string) infoLog;
        }

        public int getProgramParameter(/*WebGLProgram*/ uint program, int pname) {
            useOwnContext();
            GL.GLint[] params = new GL.GLint[1];
            glGetProgramiv(program, pname, params);
            int result = params[0];
            return result;
        }

        public int getRenderbufferParameter(int target, int pname) {
            useOwnContext();
            int[] result = new int[1];
            glGetRenderbufferParameteriv(target, pname, result);
            return result[0];
        }

        public string getShaderInfoLog(/*WebGLShader*/ uint shader) {
            useOwnContext();
            int[] bufSize = new int[1];
            GLsizei[] bufLength = new GLsizei[1];
            glGetShaderiv(shader, GL_INFO_LOG_LENGTH, bufSize);
            // char *buf = malloc((bufSize + 1) * sizeof(char));
            GLubyte[] buf = new GLubyte[bufSize[0] + 1];
            glGetShaderInfoLog(shader, bufSize[0], bufLength, buf);
            if (bufLength[0] < bufSize[0])
            {
                // buf = realloc(buf, (bufLength + 1) * sizeof(char));
                buf.resize(bufLength[0] + 1);
            }
            buf[bufLength[0]] = 0;
            return (string) buf;
        }

        public int getShaderParameter(/*WebGLShader*/ uint shader, int pname) {
            useOwnContext();
            int[] result = new int[1];
            glGetShaderiv(shader, pname, result);
            return result[0];
        }

        public WebGLShaderPrecisionFormat getShaderPrecisionFormat(int shadertype, int precisiontype) {
            useOwnContext();
            int[] precision = new int[2];
            int[] range = new int[2];

            glGetShaderPrecisionFormat(shadertype, precisiontype, range, precision);

            var res = WebGLShaderPrecisionFormat() {
                precision = (int) precision[0],
                rangeMin = (int) range[0],
                rangeMax = (int) range[1],
            };
            return res;
        }

        public string getShaderSource(/*WebGLShader*/ uint shader) {
            useOwnContext();
            int[] bufSize = new int[1];
            GLsizei[] bufLength = new GLsizei[1];
            glGetShaderiv(shader, GL_SHADER_SOURCE_LENGTH, bufSize);
            GLubyte[] buf = new GLubyte[bufSize[0] + 1];
            glGetShaderSource(shader, bufSize[0], bufLength, buf);
            if (bufLength[0] < bufSize[0]) {
                buf.resize(bufLength[0] + 1);
            }
            buf[bufLength[0]] = 0;
            return (string) buf;
        }

        public string getString(int pname) {
            useOwnContext();
            // `glGetString` is declared `unowned string?` and MEANS it: every
            // name it does not answer for this context returns NULL, and the
            // return type here promised otherwise. Empty string matches
            // `WebGL2RenderingContext.getStringi`, which has always done `?? ""`.
            return glGetString(pname) ?? "";
        }

        /**
         * Does this context answer `glGetStringi(GL_EXTENSIONS, i)`?
         *
         * Decided from `GL_VERSION` rather than by TRYING the old call and
         * recovering from its failure, because the failure is not free: in a
         * core profile `glGetString(GL_EXTENSIONS)` is specified to raise
         * `GL_INVALID_ENUM`, and a probe that leaves an error queued makes the
         * next `getError()` a consumer calls report a fault this class invented.
         *
         * `GL_VERSION` is the one query legal in every profile and version, and
         * its string starts with the number in both dialects — `"4.1 INTEL…"`,
         * `"4.6 (Compatibility Profile) Mesa…"`, `"OpenGL ES 3.0 Mesa…"` — so
         * one predicate covers desktop GL and GLES, which is the point: the
         * indexed form arrived in 3.0 on BOTH.
         */
        private bool hasIndexedExtensionQuery() {
            unowned string? version = glGetString(GL_VERSION);
            if (version == null) {
                return false;
            }
            string number = version.has_prefix("OpenGL ES ")
                ? version.substring("OpenGL ES ".length)
                : version;
            return int.parse(number) >= 3;
        }

        /**
         * Create and bind the vertex-array object that stands in for WebGL's
         * object 0, if this context is one that has none.
         *
         * WEBGL GUARANTEES A USABLE VERTEX-ARRAY STATE WITH NOTHING BOUND; A
         * DESKTOP GL CORE PROFILE DOES NOT. GLES (hence WebGL) keeps object 0 as
         * a real, usable vertex array, so `enableVertexAttribArray` +
         * `drawArrays` with nothing bound is the NORMAL path and every WebGL1
         * consumer takes it. In a core profile object 0 does not exist and both
         * calls are `GL_INVALID_OPERATION`.
         *
         * Measured on this repo's macOS test VM (macOS 15.7.9, Apple Software
         * Renderer), the same CGL context sequence per profile:
         *
         *     legacy 2.1  enableVertexAttribArray → 0x0    drawArrays → 0x0
         *     4.1 core    enableVertexAttribArray → 0x502  drawArrays → 0x502
         *     4.1 core, with a VAO bound          → clean
         *
         * That is the pending `GL_INVALID_OPERATION` the darwin ledger recorded
         * before the first draw, and — since a draw that raises it draws nothing
         * — the black window behind it. macOS reaches this and Linux does not for
         * one reason: CGL offers NO GLES profile at all, so GDK hands out desktop
         * GL 4.1 there while it hands out GLES on a typical Linux host.
         *
         * Binding one VAO for the context's lifetime is what a WebGL
         * implementation on desktop GL does; the alternative — teaching every
         * draw path to bind one — would put the same call on the hot path.
         *
         * @return the id bound, or 0 when this context needs no stand-in
         */
        public uint ensureDefaultVertexArray() {
            useOwnContext();
            if (default_vao != 0) {
                return default_vao;
            }
            if (!needsDefaultVertexArray()) {
                return 0;
            }
            GL.GLuint[] ids = new GL.GLuint[1];
            glGenVertexArrays(1, ids);
            default_vao = (uint) ids[0];
            glBindVertexArray((GL.GLuint) default_vao);
            return default_vao;
        }

        /**
         * Is this a context whose object 0 is not a usable vertex array?
         *
         * True for a desktop-GL CORE profile and nothing else. The profile is
         * ASKED FOR rather than inferred from the OS: `GL_CONTEXT_PROFILE_MASK`
         * is the query that answers it, a compatibility profile keeps object 0
         * (so Mesa's `4.6 (Compatibility Profile)` on win32 needs no stand-in and
         * must not get one), and GLES keeps it at every version.
         *
         * The mask itself only exists from GL 3.2, which is also the first
         * version that can be core — so the version gate is not a precaution
         * around the query, it IS the answer for everything below it.
         */
        private bool needsDefaultVertexArray() {
            unowned string? version = glGetString(GL_VERSION);
            if (version == null || version.has_prefix("OpenGL ES ")) {
                return false;
            }
            if (!versionAtLeast(version, 3, 2)) {
                return false;
            }
            GL.GLint[] mask = new GL.GLint[1];
            glGetIntegerv(GL_CONTEXT_PROFILE_MASK, mask);
            return (mask[0] & GL_CONTEXT_CORE_PROFILE_BIT) != 0;
        }

        /** Does a `GL_VERSION` string report at least `major.minor`? */
        private static bool versionAtLeast(string version, int major, int minor) {
            string[] parts = version.split(".", 3);
            if (parts.length < 2) {
                return false;
            }
            int have_major = int.parse(parts[0]);
            int have_minor = int.parse(parts[1]);
            return have_major > major || (have_major == major && have_minor >= minor);
        }

        public string[] getSupportedExtensions() {
            useOwnContext();
            // GL_EXTENSIONS AS A SINGLE STRING DOES NOT EXIST IN A CORE PROFILE.
            // Since OpenGL 3.0 `glGetString(GL_EXTENSIONS)` is specified to raise
            // `GL_INVALID_ENUM` and return NULL there; the list must be read with
            // `GL_NUM_EXTENSIONS` + `glGetStringi`. GLES kept the string form, so
            // the same call answers on one context and returns NULL on another —
            // which is exactly how this shipped: nothing in the suite pins a
            // profile, Linux hands out one that still answers, and the NULL only
            // appears where a core context does. Dereferencing it was three
            // `g_strsplit: assertion 'string != NULL' failed` criticals and then a
            // silent process death (#1101, measured on win32 with a real ICD and
            // confirmed as a NULL on macOS by direct probe).
            if (hasIndexedExtensionQuery()) {
                GL.GLint[] count = new GL.GLint[1];
                glGetIntegerv(GL_NUM_EXTENSIONS, count);
                string[] names = new string[0];
                for (int i = 0; i < count[0]; i++) {
                    unowned string? name = glGetStringi(GL_EXTENSIONS, (GL.GLuint) i);
                    if (name != null) {
                        names += name;
                    }
                }
                return names;
            }

            unowned string? joined = glGetString(GL_EXTENSIONS);
            if (joined == null) {
                // Pre-3.0 and still no string: nothing to report. An empty list is
                // the honest answer and the one WebGL's own
                // `getSupportedExtensions()` gives for a context that exposes none.
                return new string[0];
            }
            return joined.split(" ", 0);
        }

        // https://github.com/stackgl/headless-gl/blob/ce1c08c0ef0c31d8c308cb828fd2f172c0bf5084/src/native/webgl.cc#L1637
        public Variant getTexParameterx(int target, int pname) {
            useOwnContext();
            if (pname == 0x84FE /* GL_TEXTURE_MAX_ANISOTROPY_EXT */) {
                float[] param_value = new float[1];
                glGetTexParameterfv(target, pname, param_value);
                return new Variant("f", param_value[0]);
            } else {
                int[] param_value = new int[1];
                glGetTexParameteriv(target, pname, param_value);
                return new Variant("i", param_value[0]);
            }
        }

        public float getTexParameterfv(int target, int pname) {
            useOwnContext();
            float[] result = new float[1];
            glGetTexParameterfv(target, pname, result);
            return result[0];
        }

        public int getTexParameteriv(int target, int pname) {
            useOwnContext();
            int[] result = new int[1];
            glGetTexParameteriv(target, pname, result);
            return result[0];
        }

        public /*WebGLUniformLocation*/ int getUniformLocation(/*WebGLProgram*/ uint program, string name) {
            useOwnContext();
            // print("getUniformLocation %u %s\n", program, name);
            return glGetUniformLocation(program, name);
        }

        // https://github.com/stackgl/headless-gl/blob/ce1c08c0ef0c31d8c308cb828fd2f172c0bf5084/src/native/webgl.cc#L1976
        public float[] getUniform(/*WebGLProgram*/ uint program, /*WebGLUniformLocation*/ int location) {
            useOwnContext();
            float[] result = new float[16];
            glGetUniformfv(program, location, result);
            return result;
        }
        
        public float[] getUniformf(/*WebGLProgram*/ uint program, /*WebGLUniformLocation*/ int location) {
            useOwnContext();
            float[] result = new float[1];
            glGetUniformfv(program, location, result);
            return result;
        }

        public float[] getUniformfv(/*WebGLProgram*/ uint program, /*WebGLUniformLocation*/ int location, int resultSize) {
            useOwnContext();
            float[] data = new float[resultSize];
            glGetUniformfv(program, location, data);
            return data;
        }

        public int[] getUniformi(/*WebGLProgram*/ uint program, /*WebGLUniformLocation*/ int location) {
            useOwnContext();
            int[] result = new int[1];
            glGetUniformiv(program, location, result);
            return result;
        }

        public int[] getUniformiv(/*WebGLProgram*/ uint program, /*WebGLUniformLocation*/ int location, int resultSize) {
            useOwnContext();
            int[] data = new int[resultSize];
            glGetUniformiv(program, location, data);
            return data;
        }

        public intptr getVertexAttribOffset(uint index, int pname) {
            useOwnContext();
            long[] result = new long[1];
            // TODO result should not be an array?!
            glGetVertexAttribPointerv(index, pname, (GL.GLvoid[]) result);
            return (intptr) result[0];
        }

        // https://github.com/stackgl/headless-gl/blob/ce1c08c0ef0c31d8c308cb828fd2f172c0bf5084/src/native/webgl.cc#L1993
        public Variant getVertexAttrib(uint index, int pname) throws TypeError {
            useOwnContext();
            int[] value = new int[1];
            switch (pname) {
                case GL_VERTEX_ATTRIB_ARRAY_ENABLED:
                case GL_VERTEX_ATTRIB_ARRAY_NORMALIZED: {
                    glGetVertexAttribiv(index, pname, value);
                    return new Variant("b", value[0] != 0);
                }
            
                case GL_VERTEX_ATTRIB_ARRAY_SIZE:
                case GL_VERTEX_ATTRIB_ARRAY_STRIDE:
                case GL_VERTEX_ATTRIB_ARRAY_TYPE:
                case GL_VERTEX_ATTRIB_ARRAY_BUFFER_BINDING: {
                    glGetVertexAttribiv(index, pname, value);
                    return new Variant("i", value[0]);
                }
            
                case GL_CURRENT_VERTEX_ATTRIB: {
                    float[] vextex_attribs = new float[4];
                    glGetVertexAttribfv(index, pname, vextex_attribs);
                    return new Variant("af", vextex_attribs);
                }
                default: {
                    throw new TypeError.CODE("GL_INVALID_ENUM %i", GL_INVALID_ENUM);
                }
            }
        }

        public float[] getVertexAttribf(uint index, int pname) {
            useOwnContext();
            float[] result = new float[1];
            glGetVertexAttribfv(index, pname, result);
            return result;
        }

        public float[] getVertexAttribfv(uint index, int pname, int resultSize) {
            useOwnContext();
            float[] data = new float[resultSize];
            glGetVertexAttribfv(index, pname, data);
            return data;
        }

        public int[] getVertexAttribi(uint index, int pname) {
            useOwnContext();
            int[] result = new int[1];
            glGetVertexAttribiv(index, pname, result);
            return result;
        }

        public void hint(int target, int mode) {
            useOwnContext();
            glHint(target, mode);
        }

        public bool isBuffer(/*WebGLBuffer*/ uint buffer) {
            useOwnContext();
            return (bool) glIsBuffer(buffer);
        }

        public bool isEnabled(int cap) {
            useOwnContext();
            return (bool) glIsEnabled(cap);
        }

        public bool isFramebuffer(/*WebGLFramebuffer*/ uint framebuffer) {
            useOwnContext();
            return (bool)  glIsFramebuffer(framebuffer);
        }

        public bool isProgram(/*WebGLProgram*/ uint program) {
            useOwnContext();
            return (bool) glIsProgram(program);
        }

        public bool isRenderbuffer(/*WebGLFramebuffer*/ uint renderbuffer) {
            useOwnContext();
            return (bool) glIsRenderbuffer(renderbuffer);
        }

        public bool isShader(/*WebGLShader*/ uint shader) {
            useOwnContext();
            return (bool) glIsShader(shader);
        }

        public bool isTexture(/*WebGLTexture*/ uint texture) {
            useOwnContext();
            return (bool) glIsTexture(texture);
        }

        public void lineWidth(float width) {
            useOwnContext();
            glLineWidth(width);
        }

        public void linkProgram(/*WebGLProgram*/ uint program) {
            useOwnContext();
            glLinkProgram(program);
        }

        // https://github.com/stackgl/headless-gl/blob/ce1c08c0ef0c31d8c308cb828fd2f172c0bf5084/src/native/webgl.cc#L374
        public void pixelStorei(int pname, int param) {
            useOwnContext();

            // Handle WebGL specific extensions
            switch(pname) {
                case UNPACK_FLIP_Y_WEBGL:
                this.unpack_flip_y = param != 0;
                break;

                case UNPACK_PREMULTIPLY_ALPHA_WEBGL:
                this.unpack_premultiply_alpha = param != 0;
                break;

                case UNPACK_COLORSPACE_CONVERSION_WEBGL:
                this.unpack_colorspace_conversion = param;
                break;

                case GL_UNPACK_ALIGNMENT:
                this.unpack_alignment = param;
                glPixelStorei(pname, param);
                break;

                case MAX_DRAW_BUFFERS_WEBGL:
                glPixelStorei(pname, param);
                break;

                default:
                glPixelStorei(pname, param);
                break;
            }

        }

        public void polygonOffset(float factor, float units) {
            useOwnContext();
            glPolygonOffset(factor, units);
        }

        public void renderbufferStorage(int target, int internalFormat, int width, int height) {
            useOwnContext();
            glRenderbufferStorage(target, internalFormat, width, height);
        }

        public void sampleCoverage(float value, bool invert) {
            useOwnContext();
            glSampleCoverage(value, (GLboolean) invert);
        }

        public void scissor(int x, int y, int width, int height) {
            useOwnContext();
            glScissor(x, y, width, height);
        }

        /**
         * The `#version` token a GLSL ES 3.00 shader must be rewritten to on this
         * context, or 0 when it must be left exactly as the consumer wrote it.
         *
         * WHY A REWRITE IS NEEDED AT ALL, and only here. `#version 300 es` is
         * accepted by a desktop GL compiler through `ARB_ES3_compatibility`,
         * which is CORE FROM GL 4.3. macOS caps CGL at 4.1 and therefore does not
         * have it — measured, `version '300' is not supported` — while it DOES
         * have `ARB_ES2_compatibility` (core from 4.1), which is exactly why
         * WebGL1's `#version 100` compiles there today and must not be touched.
         * The one-version gap between those two extensions is the whole reason
         * WebGL1 works on macOS and WebGL2 does not.
         *
         * So the predicate is the EXTENSION, not the OS and not the version
         * alone: Mesa on win32 reports `4.6 (Compatibility Profile)` and has
         * `ARB_ES3_compatibility`, so it compiles the consumer's own dialect and
         * a rewrite there would be gratuitous — changing source we were not asked
         * to change, on a context that never needed it.
         *
         * Returns 0 for a GLES context (the dialect IS native there), for a
         * desktop context that already speaks GLSL ES 3.00, and for a desktop
         * GLSL below 3.30 — below that there are no `layout` qualifiers, so the
         * rewrite could not produce a compilable shader and failing at
         * `#version` is the more honest error.
         */
        private int detectShaderDialectTarget() {
            if (acceptsGles3AsWritten()) {
                return 0;
            }
            unowned string? glsl = glGetString(GL_SHADING_LANGUAGE_VERSION);
            if (glsl == null) {
                return 0;
            }
            string[] parts = glsl.split(".", 3);
            if (parts.length < 2) {
                return 0;
            }
            int major = int.parse(parts[0]);
            int minor = int.parse(parts[1]);
            // "4.10" spells the minor as 10, "4.6" as 6 — both mean 4.60/4.10 in
            // `#version` terms, which is a two-digit minor.
            int token = major * 100 + (minor >= 10 ? minor : minor * 10);
            return token >= 330 ? token : 0;
        }

        /**
         * Does this context take a GLSL ES 3.00 shader — and a GLES 3.0 piece of
         * STATE — exactly as the consumer wrote it?
         *
         * One question for two gaps, because they arrived together: `ARB_ES3_
         * compatibility` is CORE FROM GL 4.3 and is what makes a desktop
         * compiler accept the ES 3.00 dialect, what makes
         * `GL_PRIMITIVE_RESTART_FIXED_INDEX` (a GLES 3.0 state) available, and
         * what makes ETC2/EAC core in desktop GL. Ask it once, here, instead of
         * reading a version in two places.
         *
         * The predicate is the EXTENSION, not the OS and not the version alone:
         * Mesa on win32 reports `4.6 (Compatibility Profile)` and HAS it, so
         * rewriting its shaders — or emulating state it already has — would
         * change a context that never needed it.
         *
         * True for a context that cannot read `GL_VERSION` at all: an unreadable
         * version is not evidence of a gap, and guessing "needs the emulation"
         * there would put desktop-GL calls on a context that may be GLES.
         */
        protected bool acceptsGles3AsWritten() {
            unowned string? version = glGetString(GL_VERSION);
            if (version == null || version.has_prefix("OpenGL ES ")) {
                return true;
            }
            if (versionAtLeast(version, 4, 3)) {
                return true;
            }
            foreach (unowned string ext in getSupportedExtensions()) {
                if (ext == "GL_ARB_ES3_compatibility") {
                    return true;
                }
            }
            return false;
        }

        /**
         * Rewrite a GLSL ES 3.00 shader into the desktop dialect this context
         * compiles. Returns `source` unchanged whenever nothing is needed.
         *
         * ONLY THE `#version` LINE CHANGES, and that is a measured scope rather
         * than a hopeful one. On macOS 15.7.9 / GL 4.1 core / GLSL 4.10, a
         * three.js-shaped GLES 3.00 pair — `layout(location=)` on attributes AND
         * fragment outputs, a `layout(std140)` uniform block, `texture()`,
         * `isampler2D` + `texelFetch`, `textureLod`, MRT, precision statements —
         * compiles clean with only this substitution, as do `invariant
         * gl_Position`, a fragment shader with no precision statement at all,
         * `gl_FragDepth`, `sampler2DShadow`, `uint`/bitfield ops, `gl_VertexID`,
         * `textureGrad`/`textureOffset`, `mediump` on a struct member and a
         * dynamically-indexed sampler array. GLSL ES 3.00 and GLSL 4.10 simply
         * agree on everything a WebGL2 consumer emits.
         *
         * `#extension … : require` is deliberately NOT rewritten. three.js 0.185
         * emits exactly two (`GL_ANGLE_clip_cull_distance`,
         * `GL_ANGLE_multi_draw`) and emits them only when the context advertises
         * those extensions, which a desktop GL context does not — so the case
         * this would guard against cannot arise from the consumer that motivated
         * the work, and silently downgrading a `require` to `enable` would turn a
         * shader's stated hard requirement into a warning behind its back.
         */
        private string translateShaderDialect(string source) {
            if (shader_dialect_target == 0 || !source.contains("#version")) {
                return source;
            }
            var translated = new StringBuilder.sized(source.length + 8);
            bool rewritten = false;
            string[] lines = source.split("\n");
            for (int i = 0; i < lines.length; i++) {
                // The directive must be the first thing in the shader bar
                // comments and blank lines, so the FIRST `#version` is the only
                // one that can be real — a later match is inside a string or a
                // comment and rewriting it would corrupt the source.
                if (!rewritten && lines[i].strip().has_prefix("#version")) {
                    rewritten = true;
                    if (lines[i].contains("300") && lines[i].contains("es")) {
                        translated.append_printf("#version %d core", shader_dialect_target);
                        if (i < lines.length - 1) {
                            translated.append_c('\n');
                        }
                        continue;
                    }
                }
                translated.append(lines[i]);
                if (i < lines.length - 1) {
                    translated.append_c('\n');
                }
            }
            return translated.str;
        }

        public void shaderSource(/*WebGLShader*/ uint shader, string source) {
            useOwnContext();
            string translated = translateShaderDialect(source);
            string[] sources = new string[]{ translated };
            int[] length = new int[1]{ translated.length };
            glShaderSource(shader, 1, sources, length);
        }

        public void stencilFunc(int func, int ref_, uint mask) {
            useOwnContext();
            glStencilFunc(func, ref_, mask);
        }

        public void stencilFuncSeparate(int face, int func, int ref_, uint mask) {
            useOwnContext();
            glStencilFuncSeparate(face, func, ref_, mask);
        }

        public void stencilMask(uint mask) {
            useOwnContext();
            glStencilMask(mask);
        }

        public void stencilMaskSeparate(int face, uint mask) {
            useOwnContext();
            glStencilMaskSeparate(face, mask);
        }

        public void stencilOp(int fail, int zfail, int zpass) {
            useOwnContext();
            glStencilOp(fail, zfail, zpass);
        }

        public void stencilOpSeparate(int face, int fail, int zfail, int zpass) {
            useOwnContext();
            glStencilOpSeparate(face, fail, zfail, zpass);
        }

        public void texParameterf(int target, int pname, float param) {
            useOwnContext();
            glTexParameterf(target, pname, param);
        }

        public void texParameteri(int target, int pname, int param) {
            useOwnContext();
            glTexParameteri(target, pname, param);
        }

        public void uniform1f(/*WebGLUniformLocation*/ int location, float x) {
            useOwnContext();
            glUniform1f(location, x);
        }

        public void uniform1i(/*WebGLUniformLocation*/ int location, int x) {
            useOwnContext();
            glUniform1i(location, x);
        }

        public void uniform2f(/*WebGLUniformLocation*/ int location, float x, float y) {
            useOwnContext();
            glUniform2f(location, x, y);
        }

        public void uniform2i(/*WebGLUniformLocation*/ int location, int x, int y) {
            useOwnContext();
            glUniform2i(location, x, y);
        }

        public void uniform3f(/*WebGLUniformLocation*/ int location, float x, float y, float z) {
            useOwnContext();
            glUniform3f(location, x, y, z);
        }

        public void uniform3i(/*WebGLUniformLocation*/ int location, int x, int y, int z) {
            useOwnContext();
            glUniform3i(location, x, y, z);
        }

        public void uniform4f(/*WebGLUniformLocation*/ int location, float x, float y, float z, float w) {
            useOwnContext();
            glUniform4f(location, x, y, z, w);
        }

        public void uniform4i(/*WebGLUniformLocation*/ int location, int x, int y, int z, int w) {
            useOwnContext();
            glUniform4i(location, x, y, z, w);
        }

        public void useProgram(/*WebGLProgram*/ uint program) {
            useOwnContext();
            glUseProgram(program);
        }

        public void validateProgram(/*WebGLProgram*/ uint program) {
            useOwnContext();
            glValidateProgram(program);
        }

        public void vertexAttrib1f(uint index, float x) {
            useOwnContext();
            glVertexAttrib1f(index, x);
        }

        public void vertexAttrib1fv(uint index, float[] v) {
            useOwnContext();
            glVertexAttrib1fv(index, v);
        }

        public void vertexAttrib2f(uint index, float x, float y) {
            useOwnContext();
            glVertexAttrib2f(index, x, y);
        }

        public void vertexAttrib2fv(uint index, float[] values) {
            useOwnContext();
            glVertexAttrib2fv(index, values);
        }
        
        public void vertexAttrib3f(uint index, float x, float y, float z) {
            useOwnContext();
            glVertexAttrib3f(index, x, y, z);
        }

        public void vertexAttrib3fv(uint index, float[] values) {
            useOwnContext();
            glVertexAttrib3fv(index, values);
        }

        public void vertexAttrib4f(uint index, float x, float y, float z, float w) {
            useOwnContext();
            glVertexAttrib4f(index, x, y, z, w);
        }

        public void vertexAttrib4fv(uint index, float[] values) {
            useOwnContext();
            glVertexAttrib4fv(index, values);
        }

        public void vertexAttribPointer(uint index, int size, uint type, bool _normalized, int stride, long offset) {
            useOwnContext();
            uint8 normalized = (uint8) _normalized;
            // print("\nVertexAttribPointer index %u size %i type %u normalized %i stride %i offset %f", index, size, type, normalized, stride, offset);
            glVertexAttribPointer(index, size, type, normalized, stride, (void*) offset);
        }

        public void viewport(int x, int y, int width, int height) {
            useOwnContext();
            glViewport(x, y, width, height);
        }

        // ─── Variant-based data transfer methods ─────────────────────────────
        // These accept GLib.Variant "ay" (byte arrays) from JavaScript and
        // forward to the corresponding raw GL calls. Shared by both WebGL1
        // and WebGL2 contexts.

        // Cached VariantType for byte-array ("ay") comparison — avoids allocating
        // a new VariantType object on every bufferData / texImage2D / readPixels call.
        private static GLib.VariantType _byte_array_vtype = new GLib.VariantType("ay");

        public bool isVariantOfByteArray(Variant variant) {
            return variant.is_of_type(_byte_array_vtype);
        }

        public void bufferData(int target, Variant variant, int usage) {
            useOwnContext();
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[bufferData] variant type must be 'ay'!");
                return;
            }

            var bytes = variant.get_data_as_bytes ();
            var size = bytes.get_size();
            var data = bytes.get_data();

            glBufferData(target, size, (GL.GLvoid[]) data, usage);
        }

        public void bufferDataSizeOnly(int target, size_t size, int usage) {
            useOwnContext();
            glBufferData(target, size, null, usage);
        }

        public void bufferSubData(int target, long offset, Variant variant) {
            useOwnContext();
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[bufferSubData] variant type must be 'ay'!");
                return;
            }

            var bytes = variant.get_data_as_bytes ();
            var size = bytes.get_size();
            glBufferSubData(target, offset, size, (GL.GLvoid[]) bytes.get_data());
        }

        public void compressedTexImage2D(int target, int level, int internalFormat, int width, int height, int border, Variant variant) {
            useOwnContext();
            if (refuseEtc2Eac(internalFormat)) {
                return;
            }
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[compressedTexImage2D] variant type must be 'ay'!");
                return;
            }

            var bytes = variant.get_data_as_bytes ();
            int imageSize = (int) bytes.get_size();

            glCompressedTexImage2D(target, level, internalFormat, width, height, border, imageSize, (GL.GLvoid[]) bytes.get_data());
        }

        public void compressedTexSubImage2D(int target, int level, int xoffset, int yoffset, int width, int height, int format, Variant variant) {
            useOwnContext();
            if (refuseEtc2Eac(format)) {
                return;
            }
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[compressedTexSubImage2D] variant type must be 'ay'!");
                return;
            }

            var bytes = variant.get_data_as_bytes ();
            int imageSize = (int) bytes.get_size();

            glCompressedTexSubImage2D(target, level, xoffset, yoffset, width, height, format, (GLsizei) imageSize, (GL.GLvoid[]) bytes.get_data());
        }

        /**
         * Refuse a compressed-texture format WebGL does not expose, with the
         * error WebGL specifies for an enum the context does not support.
         *
         * ETC2/EAC is the case this exists for, and the ledger's description of it
         * — "the mandatory ETC2/EAC formats" — was the GLES 3.0 rule rather than
         * WebGL's. WebGL 2.0 removes all ten ("No ETC2 and EAC compressed texture
         * formats") and re-offers them through `WEBGL_compressed_texture_etc`,
         * which this package does not implement, so the WebGL 2 answer for one of
         * them is `INVALID_ENUM` on EVERY context.
         *
         * Handing the number to the driver is what this replaces, and it is not a
         * uniform outcome to leave to chance: on this host's desktop GL 4.1 the
         * driver happens to answer `INVALID_ENUM` too (measured), while on the
         * GLES 3.x context a typical Linux runner gets, every one of the ten is a
         * VALID format and the upload SILENTLY SUCCEEDS — a WebGL 2 program that
         * agrees with the spec on one platform and not on another, decided by the
         * driver instead of by the API. `getInternalformatParameter` is the other
         * place the same number leaks, as a list of the driver's formats.
         *
         * @return true when the call was refused and must not reach GL
         */
        protected bool refuseEtc2Eac(int internalFormat) {
            if (!isEtc2Eac(internalFormat)) {
                return false;
            }
            setError(GL_INVALID_ENUM);
            return true;
        }

        /**
         * The ten ETC2/EAC `internalformat` values, recognised as NUMBERS.
         *
         * A consumer cannot name them through this API at all — the extension
         * object that carries the names is the one it does not have — so the
         * refusal has to recognise the value it put on the stack.
         */
        private static bool isEtc2Eac(int internalFormat) {
            switch (internalFormat) {
                case GL_COMPRESSED_R11_EAC:
                case GL_COMPRESSED_SIGNED_R11_EAC:
                case GL_COMPRESSED_RG11_EAC:
                case GL_COMPRESSED_SIGNED_RG11_EAC:
                case GL_COMPRESSED_RGB8_ETC2:
                case GL_COMPRESSED_SRGB8_ETC2:
                case GL_COMPRESSED_RGB8_PUNCHTHROUGH_ALPHA1_ETC2:
                case GL_COMPRESSED_SRGB8_PUNCHTHROUGH_ALPHA1_ETC2:
                case GL_COMPRESSED_RGBA8_ETC2_EAC:
                case GL_COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:
                    return true;
                default:
                    return false;
            }
        }

        public uint8[] readPixels(int x, int y, int width, int height, int format, int type, Variant variant) {
            useOwnContext();
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[readPixels] variant type must be 'ay'!");
                return new uint8[0];
            }

            var bytes = variant.get_data_as_bytes ();
            var pixels = bytes.get_data();

            glReadPixels(x, y, width, height, format, type, (GL.GLvoid[]) pixels);
            return pixels;
        }

        public void texImage2D(int target, int level, int internalFormat, int width, int height, int border, int format, int type, Variant variant) {
            useOwnContext();
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[texImage2D] variant type must be 'ay'!");
                return;
            }

            var bytes = variant.get_data_as_bytes ();
            var pixels = bytes.get_data();

            glTexImage2D(target, level, internalFormat, width, height, border, format, type, (GL.GLvoid[]) pixels);
        }

        public void texImage2DFromPixbuf(int target, int level, int internalFormat, int format, int type, Gdk.Pixbuf *source) {
            useOwnContext();
            int width  = source->get_width();
            int height = source->get_height();
            var pixels = source->get_pixels();
            glTexImage2D(target, level, internalFormat, width, height, 0, format, type, (GL.GLvoid[]) pixels);
        }

        public void texSubImage2D(int target, int level, int xoffset, int yoffset, int width, int height, int format, int type, Variant variant) {
            useOwnContext();
            if (!this.isVariantOfByteArray(variant)) {
                printerr("[texSubImage2D] variant type must be 'ay'!");
                return;
            }

            var bytes = variant.get_data_as_bytes ();
            var pixels = bytes.get_data();

            glTexSubImage2D(target, level, xoffset, yoffset, width, height, format, type, (GL.GLvoid[]) pixels);
        }

        public void texSubImage2DFromPixbuf(int target, int level, int xoffset, int yoffset, int format, int type, Gdk.Pixbuf *source) {
            useOwnContext();
            int width  = source->get_width();
            int height = source->get_height();
            var pixels = source->get_pixels();

            glTexSubImage2D(target, level, xoffset, yoffset, width, height, format, type, (GL.GLvoid[]) pixels);
        }

        public void uniform1fv(int location, int vLength, float[] value) {
            useOwnContext();
            glUniform1fv(location, vLength, value);
        }

        public void uniform1iv(int location, int vLength, int[] value) {
            useOwnContext();
            glUniform1iv(location, vLength, value);
        }

        public void uniform2fv(int location, int vLength, float[] value) {
            useOwnContext();
            glUniform2fv(location, vLength, value);
        }

        public void uniform2iv(int location, int vLength, int[] value) {
            useOwnContext();
            glUniform2iv(location, vLength, value);
        }

        public void uniform3fv(int location, int vLength, float[] value) {
            useOwnContext();
            glUniform3fv(location, vLength, value);
        }

        public void uniform3iv(int location, int vLength, int[] value) {
            useOwnContext();
            glUniform3iv(location, vLength, value);
        }

        public void uniform4fv(int location, int vLength, float[] value) {
            useOwnContext();
            glUniform4fv(location, vLength, value);
        }

        public void uniform4iv(int location, int vLength, int[] value) {
            useOwnContext();
            glUniform4iv(location, vLength, value);
        }

        public void uniformMatrix2fv(int location, bool transpose, float[] value) {
            useOwnContext();
            int valueLength = value.length;
            glUniformMatrix2fv(location, valueLength / 4, (uint8) transpose, value);
        }

        public void uniformMatrix3fv(int location, bool transpose, float[] value) {
            useOwnContext();
            int valueLength = value.length;
            glUniformMatrix3fv(location, valueLength / 9, (uint8) transpose, value);
        }

        public void uniformMatrix4fv(int location, bool transpose, float[] value) {
            useOwnContext();
            int valueLength = value.length;
            glUniformMatrix4fv(location, valueLength / 16, (uint8) transpose, value);
        }

    }
}
