// WebGL2 native context for GJS — original implementation using libepoxy (OpenGL ES 3.0)
// Reference: refs/headless-gl/src/native/webgl.cc, refs/headless-gl/src/native/bindings.cc

namespace Gwebgl {

    using GL;

    public class WebGL2RenderingContext: WebGLRenderingContextBase {

        public int width { get; construct; }
        public int height { get; construct; }
        public bool alpha { get; construct; }
        public bool depth { get; construct; }
        public bool stencil { get; construct; }
        public bool antialias { get; construct; }
        public bool premultipliedAlpha { get; construct; }
        public bool preserveDrawingBuffer { get; construct; }
        public bool preferLowPowerToHighPerformance { get; construct; }
        public bool failIfMajorPerformanceCaveat { get; construct; }

        // Sync object store: maps uint IDs → pointer values (GLsync is an opaque C pointer)
        private HashTable<uint, ulong> _sync_ptrs = new HashTable<uint, ulong> (null, null);
        private uint _sync_counter = 0;

        /**
         * 1 when this context needs `GL_PRIMITIVE_RESTART` +
         * `glPrimitiveRestartIndex` in place of the state WebGL 2.0 assumes, 0
         * when it has that state. See {@link beforeIndexedDraw}.
         *
         * `int` with 0 meaning "nothing to do", the shape the base's
         * `shader_dialect_target` uses for the same decision: both are read on
         * every draw or compile, so the emulated case must be the early exit.
         */
        private int primitive_restart_emulated = 0;

        public WebGL2RenderingContext(
            int width,
            int height,
            bool alpha,
            bool depth,
            bool stencil,
            bool antialias,
            bool premultipliedAlpha,
            bool preserveDrawingBuffer,
            bool preferLowPowerToHighPerformance,
            bool failIfMajorPerformanceCaveat
        ) {
        }

        construct {
            // Decided ONCE, and in the base's `construct` this runs after — the
            // same moment and the same precondition (`ensureDefaultVertexArray`
            // and `detectShaderDialectTarget` are decided there, because the
            // context is ALREADY current and the answer cannot change for its
            // lifetime).
            if (acceptsGles3AsWritten()) {
                // The state exists here, so the always-on behaviour is one call —
                // and it has to be made, because GLES 3.0 gives
                // PRIMITIVE_RESTART_FIXED_INDEX the initial value DISABLED
                // (GLES 3.0 §14.9.1). A driver that already had it on would not
                // notice; llvmpipe and Adreno do not, so without this a WebGL 2
                // program sees a strip drawn through its restart index and the
                // behaviour differs between two hosts running the same shader.
                // Desktop GL 3.1+ is the opposite default — PRIMITIVE_RESTART
                // starts ENABLED — which is why this cannot be reasoned about
                // from the OS either.
                glEnable(GL_PRIMITIVE_RESTART_FIXED_INDEX);
            } else {
                // No state to enable: `beforeIndexedDraw` supplies the behaviour
                // per draw instead.
                primitive_restart_emulated = 1;
            }
        }

        /**
         * ANGLE's `GL_PRIMITIVE_RESTART_FIXED_INDEX` emulation.
         *
         * WebGL 2.0 removes the state and "behaves as though it were always
         * enabled": when a draw processes an index equal to the maximum for its
         * data type, the vertex is not processed and the primitive is cut. On
         * GLES 3.0 and desktop GL 4.3+ that is one `Enable`. Where
         * `ARB_ES3_compatibility` is missing — macOS caps CGL at desktop GL 4.1,
         * and offers no GLES profile at all — the GL 4.1 API has
         * `GL_PRIMITIVE_RESTART` plus `glPrimitiveRestartIndex`, which is what
         * ANGLE drives on the same backends, and the comparison value becomes a
         * number this layer supplies.
         *
         * Set PER DRAW, because it is the ELEMENT TYPE that decides the value
         * (0xFF / 0xFFFF / 0xFFFFFFFF) and one index buffer can be drawn as more
         * than one type. The `Enable` rides along rather than being latched at
         * construction, so a context state a consumer reached through the raw GL
         * enum (not a WebGL enum, so a conforming one never does) cannot leave it
         * off underneath us.
         */
        protected override void beforeIndexedDraw(int elementType) {
            if (primitive_restart_emulated == 0) {
                return;
            }
            glEnable(GL_PRIMITIVE_RESTART);
            glPrimitiveRestartIndex(fixedRestartIndex(elementType));
        }

        /** The largest index the element type can carry: what a restart cuts at. */
        private static uint fixedRestartIndex(int elementType) {
            if (elementType == GL_UNSIGNED_INT) {
                return uint.MAX;
            }
            if (elementType == GL_UNSIGNED_SHORT) {
                return 0xFFFF;
            }
            return 0xFF;
        }

        // ─── Vertex Array Objects ─────────────────────────────────────────────

        public uint createVertexArray() {
            useOwnContext();
            GL.GLuint[] ids = new GL.GLuint[1];
            glGenVertexArrays(1, ids);
            return (uint) ids[0];
        }

        public void deleteVertexArray(uint vao) {
            useOwnContext();
            GL.GLuint[] ids = { (GL.GLuint) vao };
            glDeleteVertexArrays(1, ids);
        }

        public bool isVertexArray(uint vao) {
            useOwnContext();
            return (bool) glIsVertexArray((GL.GLuint) vao);
        }

        public void bindVertexArray(uint vao) {
            useOwnContext();
            // `gl.bindVertexArray(null)` means "back to the default vertex array",
            // and on a core profile that array is `default_vao`, not 0 — binding 0
            // there is the state in which the next draw is GL_INVALID_OPERATION.
            // `default_vao` is 0 wherever no stand-in was needed, so this is the
            // identity on every other context (see
            // `WebGLRenderingContextBase.ensureDefaultVertexArray`).
            glBindVertexArray((GL.GLuint) (vao == 0 ? default_vao : vao));
        }

        // ─── Query Objects ────────────────────────────────────────────────────

        public uint createQuery() {
            useOwnContext();
            GL.GLuint[] ids = new GL.GLuint[1];
            glGenQueries(1, ids);
            return (uint) ids[0];
        }

        public void deleteQuery(uint query) {
            useOwnContext();
            GL.GLuint[] ids = { (GL.GLuint) query };
            glDeleteQueries(1, ids);
        }

        public bool isQuery(uint query) {
            useOwnContext();
            return (bool) glIsQuery((GL.GLuint) query);
        }

        public void beginQuery(int target, uint query) {
            useOwnContext();
            glBeginQuery((GL.GLenum) target, (GL.GLuint) query);
        }

        public void endQuery(int target) {
            useOwnContext();
            glEndQuery((GL.GLenum) target);
        }

        public int getQueryParameter(uint query, int pname) {
            useOwnContext();
            GL.GLuint[] result = new GL.GLuint[1];
            glGetQueryObjectuiv((GL.GLuint) query, (GL.GLenum) pname, result);
            return (int) result[0];
        }

        // ─── Sampler Objects ──────────────────────────────────────────────────

        public uint createSampler() {
            useOwnContext();
            GL.GLuint[] ids = new GL.GLuint[1];
            glGenSamplers(1, ids);
            return (uint) ids[0];
        }

        public void deleteSampler(uint sampler) {
            useOwnContext();
            GL.GLuint[] ids = { (GL.GLuint) sampler };
            glDeleteSamplers(1, ids);
        }

        public bool isSampler(uint sampler) {
            useOwnContext();
            return (bool) glIsSampler((GL.GLuint) sampler);
        }

        public void bindSampler(uint unit, uint sampler) {
            useOwnContext();
            glBindSampler((GL.GLuint) unit, (GL.GLuint) sampler);
        }

        public void samplerParameteri(uint sampler, int pname, int param) {
            useOwnContext();
            glSamplerParameteri((GL.GLuint) sampler, (GL.GLenum) pname, (GL.GLint) param);
        }

        public void samplerParameterf(uint sampler, int pname, float param) {
            useOwnContext();
            glSamplerParameterf((GL.GLuint) sampler, (GL.GLenum) pname, (GL.GLfloat) param);
        }

        public float getSamplerParameterf(uint sampler, int pname) {
            useOwnContext();
            GL.GLfloat[] result = new GL.GLfloat[1];
            glGetSamplerParameterfv((GL.GLuint) sampler, (GL.GLenum) pname, result);
            return (float) result[0];
        }

        public int getSamplerParameteri(uint sampler, int pname) {
            useOwnContext();
            GL.GLint[] result = new GL.GLint[1];
            glGetSamplerParameteriv((GL.GLuint) sampler, (GL.GLenum) pname, result);
            return (int) result[0];
        }

        // ─── Sync Objects ─────────────────────────────────────────────────────

        public uint fenceSync(int condition, int flags) {
            useOwnContext();
            var sync = glFenceSync((GL.GLenum) condition, (GL.GLbitfield) flags);
            var id = ++_sync_counter;
            _sync_ptrs.insert(id, (ulong) (void*) sync);
            return id;
        }

        public bool isSync(uint syncId) {
            useOwnContext();
            if (!_sync_ptrs.contains(syncId)) return false;
            unowned GL.GLsync sync = (GL.GLsync) (void*) _sync_ptrs.lookup(syncId);
            return (bool) glIsSync(sync);
        }

        public void deleteSync(uint syncId) {
            useOwnContext();
            if (!_sync_ptrs.contains(syncId)) return;
            unowned GL.GLsync sync = (GL.GLsync) (void*) _sync_ptrs.lookup(syncId);
            glDeleteSync(sync);
            _sync_ptrs.remove(syncId);
        }

        public int clientWaitSync(uint syncId, int flags, uint64 timeout) {
            useOwnContext();
            if (!_sync_ptrs.contains(syncId)) return 0x911C; // GL_WAIT_FAILED
            unowned GL.GLsync sync = (GL.GLsync) (void*) _sync_ptrs.lookup(syncId);
            return (int) glClientWaitSync(sync, (GL.GLbitfield) flags, (GL.GLuint64) timeout);
        }

        public void waitSync(uint syncId, int flags, uint64 timeout) {
            useOwnContext();
            if (!_sync_ptrs.contains(syncId)) return;
            unowned GL.GLsync sync = (GL.GLsync) (void*) _sync_ptrs.lookup(syncId);
            glWaitSync(sync, (GL.GLbitfield) flags, (GL.GLuint64) timeout);
        }

        public int getSyncParameter(uint syncId, int pname) {
            useOwnContext();
            if (!_sync_ptrs.contains(syncId)) return 0;
            unowned GL.GLsync sync = (GL.GLsync) (void*) _sync_ptrs.lookup(syncId);
            GL.GLsizei[] length = new GL.GLsizei[1];
            GL.GLint[] values = new GL.GLint[1];
            glGetSynciv(sync, (GL.GLenum) pname, 1, length, values);
            return (int) values[0];
        }

        // ─── Transform Feedback ───────────────────────────────────────────────

        public uint createTransformFeedback() {
            useOwnContext();
            GL.GLuint[] ids = new GL.GLuint[1];
            glGenTransformFeedbacks(1, ids);
            return (uint) ids[0];
        }

        public void deleteTransformFeedback(uint tf) {
            useOwnContext();
            GL.GLuint[] ids = { (GL.GLuint) tf };
            glDeleteTransformFeedbacks(1, ids);
        }

        public bool isTransformFeedback(uint tf) {
            useOwnContext();
            return (bool) glIsTransformFeedback((GL.GLuint) tf);
        }

        public void bindTransformFeedback(int target, uint tf) {
            useOwnContext();
            glBindTransformFeedback((GL.GLenum) target, (GL.GLuint) tf);
        }

        public void beginTransformFeedback(int primitiveMode) {
            useOwnContext();
            glBeginTransformFeedback((GL.GLenum) primitiveMode);
        }

        public void endTransformFeedback() {
            useOwnContext();
            glEndTransformFeedback();
        }

        public void pauseTransformFeedback() {
            useOwnContext();
            glPauseTransformFeedback();
        }

        public void resumeTransformFeedback() {
            useOwnContext();
            glResumeTransformFeedback();
        }

        public void transformFeedbackVaryings(uint program, string[] varyings, int bufferMode) {
            useOwnContext();
            glTransformFeedbackVaryings((GL.GLuint) program, (GL.GLsizei) varyings.length, varyings, (GL.GLenum) bufferMode);
        }

        public Variant getTransformFeedbackVarying(uint program, uint index) {
            useOwnContext();
            var builder = new VariantBuilder(new VariantType("a{sv}"));
            GL.GLsizei[] length = new GL.GLsizei[1];
            GL.GLsizei[] size = new GL.GLsizei[1];
            GL.GLenum[] type = new GL.GLenum[1];
            GL.GLubyte[] name = new GL.GLubyte[256];
            glGetTransformFeedbackVarying((GL.GLuint) program, (GL.GLuint) index, 256, length, size, type, name);
            string nameStr = ((string) name).substring(0, (int) length[0]);
            builder.add("{sv}", "name", new Variant.string(nameStr));
            builder.add("{sv}", "size", new Variant.int32((int) size[0]));
            builder.add("{sv}", "type", new Variant.int32((int) type[0]));
            return builder.end();
        }

        // ─── Indexed Buffer Binding ───────────────────────────────────────────

        public void bindBufferBase(int target, uint index, uint buffer) {
            useOwnContext();
            glBindBufferBase((GL.GLenum) target, (GL.GLuint) index, (GL.GLuint) buffer);
        }

        public void bindBufferRange(int target, uint index, uint buffer, long offset, long size) {
            useOwnContext();
            glBindBufferRange((GL.GLenum) target, (GL.GLuint) index, (GL.GLuint) buffer, (GL.GLintptr) offset, (GL.GLsizeiptr) size);
        }

        public void copyBufferSubData(int readTarget, int writeTarget, long readOffset, long writeOffset, long size) {
            useOwnContext();
            glCopyBufferSubData((GL.GLenum) readTarget, (GL.GLenum) writeTarget, (GL.GLintptr) readOffset, (GL.GLintptr) writeOffset, (GL.GLsizeiptr) size);
        }

        public uint8[] getBufferSubData(int target, long srcByteOffset, int length) {
            useOwnContext();
            // glGetBufferSubData is desktop GL only (not GLES); use glMapBufferRange instead.
            var ptr = (uint8*) glMapBufferRange((GL.GLenum) target, (GL.GLintptr) srcByteOffset, (GL.GLsizeiptr) length, GL_MAP_READ_BIT);
            var data = new uint8[length];
            if (ptr != null) {
                Memory.copy(data, ptr, length);
                glUnmapBuffer((GL.GLenum) target);
            }
            return data;
        }

        // ─── 3D Textures ──────────────────────────────────────────────────────

        public void texImage3D(int target, int level, int internalFormat, int width, int height, int depth, int border, int format, int type, Variant variant) {
            useOwnContext();
            if (!isVariantOfByteArray(variant)) {
                printerr("[texImage3D] variant type must be 'ay'!");
                return;
            }
            var bytes = variant.get_data_as_bytes();
            glTexImage3D((GL.GLenum) target, (GL.GLint) level, (GL.GLint) internalFormat, (GL.GLsizei) width, (GL.GLsizei) height, (GL.GLsizei) depth, (GL.GLint) border, (GL.GLenum) format, (GL.GLenum) type, (GL.GLvoid[]) bytes.get_data());
        }

        public void texImage3DNull(int target, int level, int internalFormat, int width, int height, int depth, int border, int format, int type) {
            useOwnContext();
            glTexImage3D((GL.GLenum) target, (GL.GLint) level, (GL.GLint) internalFormat, (GL.GLsizei) width, (GL.GLsizei) height, (GL.GLsizei) depth, (GL.GLint) border, (GL.GLenum) format, (GL.GLenum) type, null);
        }

        public void texSubImage3D(int target, int level, int xoffset, int yoffset, int zoffset, int width, int height, int depth, int format, int type, Variant variant) {
            useOwnContext();
            if (!isVariantOfByteArray(variant)) {
                printerr("[texSubImage3D] variant type must be 'ay'!");
                return;
            }
            var bytes = variant.get_data_as_bytes();
            glTexSubImage3D((GL.GLenum) target, (GL.GLint) level, (GL.GLint) xoffset, (GL.GLint) yoffset, (GL.GLint) zoffset, (GL.GLsizei) width, (GL.GLsizei) height, (GL.GLsizei) depth, (GL.GLenum) format, (GL.GLenum) type, (GL.GLvoid[]) bytes.get_data());
        }

        public void compressedTexImage3D(int target, int level, int internalFormat, int width, int height, int depth, int border, Variant variant) {
            useOwnContext();
            if (refuseEtc2Eac(internalFormat)) {
                return;
            }
            if (!isVariantOfByteArray(variant)) {
                printerr("[compressedTexImage3D] variant type must be 'ay'!");
                return;
            }
            var bytes = variant.get_data_as_bytes();
            int imageSize = (int) bytes.get_size();
            glCompressedTexImage3D((GL.GLenum) target, (GL.GLint) level, (GL.GLenum) internalFormat, (GL.GLsizei) width, (GL.GLsizei) height, (GL.GLsizei) depth, (GL.GLint) border, (GL.GLsizei) imageSize, (GL.GLvoid[]) bytes.get_data());
        }

        public void compressedTexSubImage3D(int target, int level, int xoffset, int yoffset, int zoffset, int width, int height, int depth, int format, Variant variant) {
            useOwnContext();
            if (refuseEtc2Eac(format)) {
                return;
            }
            if (!isVariantOfByteArray(variant)) {
                printerr("[compressedTexSubImage3D] variant type must be 'ay'!");
                return;
            }
            var bytes = variant.get_data_as_bytes();
            int imageSize = (int) bytes.get_size();
            glCompressedTexSubImage3D((GL.GLenum) target, (GL.GLint) level, (GL.GLint) xoffset, (GL.GLint) yoffset, (GL.GLint) zoffset, (GL.GLsizei) width, (GL.GLsizei) height, (GL.GLsizei) depth, (GL.GLenum) format, (GL.GLsizei) imageSize, (GL.GLvoid[]) bytes.get_data());
        }

        public void copyTexSubImage3D(int target, int level, int xoffset, int yoffset, int zoffset, int x, int y, int width, int height) {
            useOwnContext();
            glCopyTexSubImage3D((GL.GLenum) target, (GL.GLint) level, (GL.GLint) xoffset, (GL.GLint) yoffset, (GL.GLint) zoffset, (GL.GLint) x, (GL.GLint) y, (GL.GLsizei) width, (GL.GLsizei) height);
        }

        public void texStorage2D(int target, int levels, int internalFormat, int width, int height) {
            useOwnContext();
            glTexStorage2D((GL.GLenum) target, (GL.GLsizei) levels, (GL.GLenum) internalFormat, (GL.GLsizei) width, (GL.GLsizei) height);
        }

        public void texStorage3D(int target, int levels, int internalFormat, int width, int height, int depth) {
            useOwnContext();
            glTexStorage3D((GL.GLenum) target, (GL.GLsizei) levels, (GL.GLenum) internalFormat, (GL.GLsizei) width, (GL.GLsizei) height, (GL.GLsizei) depth);
        }

        public void framebufferTextureLayer(int target, int attachment, uint texture, int level, int layer) {
            useOwnContext();
            glFramebufferTextureLayer((GL.GLenum) target, (GL.GLenum) attachment, (GL.GLuint) texture, (GL.GLint) level, (GL.GLint) layer);
        }

        // ─── Instancing & Advanced Draw ───────────────────────────────────────

        public void drawArraysInstanced(int mode, int first, int count, int instanceCount) {
            useOwnContext();
            glDrawArraysInstanced((GL.GLenum) mode, (GL.GLint) first, (GL.GLsizei) count, (GL.GLsizei) instanceCount);
        }

        public void drawElementsInstanced(int mode, int count, int type, long offset, int instanceCount) {
            useOwnContext();
            beforeIndexedDraw(type);
            glDrawElementsInstanced((GL.GLenum) mode, (GL.GLsizei) count, (GL.GLenum) type, (GL.GLvoid*) offset, (GL.GLsizei) instanceCount);
        }

        public void vertexAttribDivisor(uint index, uint divisor) {
            useOwnContext();
            glVertexAttribDivisor((GL.GLuint) index, (GL.GLuint) divisor);
        }

        public void vertexAttribIPointer(uint index, int size, int type, int stride, long offset) {
            useOwnContext();
            unowned GL.GLvoid[] ptr = (GL.GLvoid[]) (void*) offset;
            glVertexAttribIPointer((GL.GLuint) index, (GL.GLint) size, (GL.GLenum) type, (GL.GLsizei) stride, ptr);
        }

        // uint[] maps to GL.GLenum[] (both unsigned 32-bit) — cast directly,
        // no intermediate array allocation or conversion loop needed.
        public void drawBuffers(uint[] buffers) {
            useOwnContext();
            glDrawBuffers((GL.GLsizei) buffers.length, (GL.GLenum[]) buffers);
        }

        public void drawRangeElements(int mode, uint start, uint end, int count, int type, long offset) {
            useOwnContext();
            beforeIndexedDraw(type);
            unowned GL.GLvoid[] ptr = (GL.GLvoid[]) (void*) offset;
            glDrawRangeElements((GL.GLenum) mode, (GL.GLuint) start, (GL.GLuint) end, (GL.GLsizei) count, (GL.GLenum) type, ptr);
        }

        public void blitFramebuffer(int srcX0, int srcY0, int srcX1, int srcY1, int dstX0, int dstY0, int dstX1, int dstY1, int mask, int filter) {
            useOwnContext();
            glBlitFramebuffer((GL.GLint) srcX0, (GL.GLint) srcY0, (GL.GLint) srcX1, (GL.GLint) srcY1, (GL.GLint) dstX0, (GL.GLint) dstY0, (GL.GLint) dstX1, (GL.GLint) dstY1, (GL.GLbitfield) mask, (GL.GLenum) filter);
        }

        /**
         * Are ``glInvalidateFramebuffer``/``glInvalidateSubFramebuffer`` reachable?
         *
         * They arrived in desktop GL 4.3 (GLES 3.0). macOS caps CGL at desktop
         * GL 4.1 and offers no GLES profile at all, and its OpenGL.framework
         * exports neither — MEASURED on macOS 15.7: of every entry point this
         * bridge uses, these two are the only ones absent (``glTexStorage3D`` and
         * ``glGetInternalformativ`` are GL 4.2 yet Apple ships them). libepoxy
         * resolves lazily and ABORTS the process on a miss, so calling them
         * unguarded would kill any macOS app that touched a WebGL2 framebuffer.
         *
         * Skipping is conformant where aborting is not: both calls are HINTS that
         * an attachment's contents are discardable, and the spec permits an
         * implementation to ignore them.
         *
         * ``epoxy_gl_version()`` reads the CURRENT context, so it may only be
         * called from a path that has one — which is why the query lives here
         * rather than at construction, and why it is not a compile-time decision.
         * Cached per process: every GL context in one process comes from the same
         * driver, so the ceiling does not move between them.
         */
        private static int invalidate_available = -1;
        private static bool canInvalidateFramebuffer() {
            if (invalidate_available < 0) {
                invalidate_available = GL.epoxyGlVersion() >= 43 ? 1 : 0;
            }
            return invalidate_available == 1;
        }

        public void invalidateFramebuffer(int target, uint[] attachments) {
            useOwnContext();
            if (!canInvalidateFramebuffer()) return;
            glInvalidateFramebuffer((GL.GLenum) target, (GL.GLsizei) attachments.length, (GL.GLenum[]) attachments);
        }

        public void invalidateSubFramebuffer(int target, uint[] attachments, int x, int y, int width, int height) {
            useOwnContext();
            if (!canInvalidateFramebuffer()) return;
            glInvalidateSubFramebuffer((GL.GLenum) target, (GL.GLsizei) attachments.length, (GL.GLenum[]) attachments, (GL.GLint) x, (GL.GLint) y, (GL.GLsizei) width, (GL.GLsizei) height);
        }

        public void readBuffer(int src) {
            useOwnContext();
            glReadBuffer((GL.GLenum) src);
        }

        public void renderbufferStorageMultisample(int target, int samples, int internalFormat, int width, int height) {
            useOwnContext();
            glRenderbufferStorageMultisample((GL.GLenum) target, (GL.GLsizei) samples, (GL.GLenum) internalFormat, (GL.GLsizei) width, (GL.GLsizei) height);
        }

        // ─── Unsigned Integer Uniforms ────────────────────────────────────────

        public void uniform1ui(int location, uint v0) {
            useOwnContext();
            glUniform1ui((GL.GLint) location, (GL.GLuint) v0);
        }

        public void uniform2ui(int location, uint v0, uint v1) {
            useOwnContext();
            glUniform2ui((GL.GLint) location, (GL.GLuint) v0, (GL.GLuint) v1);
        }

        public void uniform3ui(int location, uint v0, uint v1, uint v2) {
            useOwnContext();
            glUniform3ui((GL.GLint) location, (GL.GLuint) v0, (GL.GLuint) v1, (GL.GLuint) v2);
        }

        public void uniform4ui(int location, uint v0, uint v1, uint v2, uint v3) {
            useOwnContext();
            glUniform4ui((GL.GLint) location, (GL.GLuint) v0, (GL.GLuint) v1, (GL.GLuint) v2, (GL.GLuint) v3);
        }

        public void uniform1uiv(int location, int vLength, uint[] value) {
            useOwnContext();
            glUniform1uiv((GL.GLint) location, (GL.GLsizei) vLength, (GL.GLuint[]) value);
        }

        public void uniform2uiv(int location, int vLength, uint[] value) {
            useOwnContext();
            glUniform2uiv((GL.GLint) location, (GL.GLsizei) vLength, (GL.GLuint[]) value);
        }

        public void uniform3uiv(int location, int vLength, uint[] value) {
            useOwnContext();
            glUniform3uiv((GL.GLint) location, (GL.GLsizei) vLength, (GL.GLuint[]) value);
        }

        public void uniform4uiv(int location, int vLength, uint[] value) {
            useOwnContext();
            glUniform4uiv((GL.GLint) location, (GL.GLsizei) vLength, (GL.GLuint[]) value);
        }

        // ─── Non-square Matrix Uniforms ───────────────────────────────────────

        public void uniformMatrix2x3fv(int location, bool transpose, float[] value) {
            useOwnContext();
            glUniformMatrix2x3fv((GL.GLint) location, (GL.GLsizei) (value.length / 6), (GL.GLboolean) ((uint8) transpose), value);
        }

        public void uniformMatrix3x2fv(int location, bool transpose, float[] value) {
            useOwnContext();
            glUniformMatrix3x2fv((GL.GLint) location, (GL.GLsizei) (value.length / 6), (GL.GLboolean) ((uint8) transpose), value);
        }

        public void uniformMatrix2x4fv(int location, bool transpose, float[] value) {
            useOwnContext();
            glUniformMatrix2x4fv((GL.GLint) location, (GL.GLsizei) (value.length / 8), (GL.GLboolean) ((uint8) transpose), value);
        }

        public void uniformMatrix4x2fv(int location, bool transpose, float[] value) {
            useOwnContext();
            glUniformMatrix4x2fv((GL.GLint) location, (GL.GLsizei) (value.length / 8), (GL.GLboolean) ((uint8) transpose), value);
        }

        public void uniformMatrix3x4fv(int location, bool transpose, float[] value) {
            useOwnContext();
            glUniformMatrix3x4fv((GL.GLint) location, (GL.GLsizei) (value.length / 12), (GL.GLboolean) ((uint8) transpose), value);
        }

        public void uniformMatrix4x3fv(int location, bool transpose, float[] value) {
            useOwnContext();
            glUniformMatrix4x3fv((GL.GLint) location, (GL.GLsizei) (value.length / 12), (GL.GLboolean) ((uint8) transpose), value);
        }

        // ─── Uniform Blocks ───────────────────────────────────────────────────

        public uint getUniformBlockIndex(uint program, string uniformBlockName) {
            useOwnContext();
            return (uint) glGetUniformBlockIndex((GL.GLuint) program, uniformBlockName);
        }

        public void uniformBlockBinding(uint program, uint uniformBlockIndex, uint uniformBlockBinding) {
            useOwnContext();
            glUniformBlockBinding((GL.GLuint) program, (GL.GLuint) uniformBlockIndex, (GL.GLuint) uniformBlockBinding);
        }

        public string getActiveUniformBlockName(uint program, uint uniformBlockIndex) {
            useOwnContext();
            GL.GLsizei[] length = new GL.GLsizei[1];
            GL.GLubyte[] name = new GL.GLubyte[256];
            glGetActiveUniformBlockName((GL.GLuint) program, (GL.GLuint) uniformBlockIndex, 256, length, name);
            return ((string) name).substring(0, (int) length[0]);
        }

        public int getActiveUniformBlockParameter(uint program, uint uniformBlockIndex, int pname) {
            useOwnContext();
            GL.GLint[] result = new GL.GLint[1];
            glGetActiveUniformBlockiv((GL.GLuint) program, (GL.GLuint) uniformBlockIndex, (GL.GLenum) pname, result);
            return (int) result[0];
        }

        public int[] getActiveUniforms(uint program, uint[] uniformIndices, int pname) {
            useOwnContext();
            GL.GLint[] result = new GL.GLint[uniformIndices.length];
            glGetActiveUniformsiv((GL.GLuint) program, (GL.GLsizei) uniformIndices.length, (GL.GLuint[]) uniformIndices, (GL.GLenum) pname, result);
            int[] output = new int[result.length];
            for (int i = 0; i < result.length; i++) {
                output[i] = (int) result[i];
            }
            return output;
        }

        // ─── Program Queries ──────────────────────────────────────────────────

        public int getFragDataLocation(uint program, string name) {
            useOwnContext();
            return (int) glGetFragDataLocation((GL.GLuint) program, name);
        }

        // ─── Indexed Parameter Queries ────────────────────────────────────────

        public int getIndexedParameteri(int target, uint index) {
            useOwnContext();
            GL.GLint[] result = new GL.GLint[1];
            glGetIntegeri_v((GL.GLenum) target, (GL.GLuint) index, result);
            return (int) result[0];
        }

        public int getInternalformatParameter(int target, int internalFormat, int pname) {
            useOwnContext();
            // The other ETC2/EAC leak, and an ADVERTISEMENT rather than an upload:
            // `glGetInternalformativ` answers for any enum the driver knows, so a
            // GLES 3.x host reports the ten formats and their properties for a
            // format WebGL 2.0 does not expose at all. Same refusal, same error.
            if (refuseEtc2Eac(internalFormat)) {
                return 0;
            }
            GL.GLint[] result = new GL.GLint[1];
            glGetInternalformativ((GL.GLenum) target, (GL.GLenum) internalFormat, (GL.GLenum) pname, 1, result);
            return (int) result[0];
        }

        public string getStringi(int name, uint index) {
            useOwnContext();
            return glGetStringi((GL.GLenum) name, (GL.GLuint) index) ?? "";
        }

    }
}
