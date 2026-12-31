package com.ultron.phone

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.media.Image
import android.opengl.GLES11Ext
import android.opengl.GLES30
import android.opengl.GLSurfaceView
import android.os.Bundle
import android.os.SystemClock
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Config
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import com.google.ar.core.Session
import com.google.ar.core.TrackingFailureReason
import com.google.ar.core.TrackingState
import com.google.ar.core.exceptions.CameraNotAvailableException
import com.google.ar.core.exceptions.NotYetAvailableException
import com.google.ar.core.exceptions.UnavailableDeviceNotCompatibleException
import com.google.ar.core.exceptions.UnavailableUserDeclinedInstallationException
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.abs

/** How a scan ended: a room, nothing because this phone cannot measure, or nothing because you left. */
sealed class Scanned {
    class Room(val json: JSONObject) : Scanned()
    object Unable : Scanned()
    object Left : Scanned()
    class Failed(val why: String) : Scanned()
}

/** The room measured live: the camera with the triangles growing over it. No picture leaves the phone or is kept. */
class RoomScanActivity : Activity(), GLSurfaceView.Renderer {
    private lateinit var view: GLSurfaceView
    private lateinit var hint: TextView
    private lateinit var done: TextView
    private var session: Session? = null
    private var asked = false
    private var ended = false
    @Volatile private var awake = false // the drawing waits for the camera

    private val room = RoomMesh()
    private val work = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    @Volatile private var fresh: Mesh? = null // for the screen to pick up
    @Volatile private var newest = Mesh(FloatArray(0), IntArray(0), FloatArray(0))
    private val start = SystemClock.elapsedRealtime()
    private val now get() = (SystemClock.elapsedRealtime() - start) / 1000f

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        view = GLSurfaceView(this).apply {
            preserveEGLContextOnPause = true
            setEGLContextClientVersion(3)
            setEGLConfigChooser(8, 8, 8, 8, 16, 0)
            setRenderer(this@RoomScanActivity)
        }
        hint = words("Ande devagar pelo cômodo, com a câmera nas paredes, no chão e nos móveis.", 16f, 0xD9040A1E.toInt()).apply { accessibilityLiveRegion = 1 }
        done = words("Pronto", 17f, 0xFF1F5EFF.toInt()).apply { alpha = 0.4f; isEnabled = false; setOnClickListener { finishScan() } }
        val leave = words("Cancelar", 17f, 0xD9040A1E.toInt()).apply { setOnClickListener { end(Scanned.Left) } }
        val note = words("Medido no celular, com o Google Play Services para RA, sujeito à Política de Privacidade do Google.", 12f, 0x99040A1E.toInt())
        val buttons = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            addView(leave, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { rightMargin = px(10) })
            addView(done, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }
        val foot = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(note, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { bottomMargin = px(10) })
            addView(buttons, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        }
        val over = FrameLayout(this).apply {
            addView(hint, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.TOP))
            addView(foot, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.BOTTOM))
        }
        setContentView(FrameLayout(this).apply { addView(view); addView(over) })
        ViewCompat.setOnApplyWindowInsetsListener(over) { v, i ->
            val b = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(px(16) + b.left, px(16) + b.top, px(16) + b.right, px(16) + b.bottom)
            i
        }
    }

    private fun px(dp: Int) = (dp * resources.displayMetrics.density).toInt()
    private fun words(t: String, size: Float, back: Int) = TextView(this).apply {
        text = t
        textSize = size
        gravity = Gravity.CENTER
        setTextColor(Color.WHITE)
        setPadding(px(18), px(14), px(18), px(14))
        background = GradientDrawable().apply { setColor(back); cornerRadius = px(24).toFloat() }
    }

    override fun onResume() {
        super.onResume()
        if (ended) return
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return end(Scanned.Failed("O Jarvis precisa da câmera para medir o ambiente."))
        try {
            if (session == null) {
                // Google's own measuring service: it asks to install or update itself when needed, then we come back here.
                if (ArCoreApk.getInstance().requestInstall(this, !asked) == ArCoreApk.InstallStatus.INSTALL_REQUESTED) { asked = true; return }
                val s = Session(this)
                session = s
                if (!s.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) return end(Scanned.Unable)
                s.configure(Config(s).apply {
                    depthMode = Config.DepthMode.AUTOMATIC
                    focusMode = Config.FocusMode.AUTO
                    updateMode = Config.UpdateMode.LATEST_CAMERA_IMAGE
                    planeFindingMode = Config.PlaneFindingMode.DISABLED
                })
            }
            wake(0)
        } catch (e: UnavailableDeviceNotCompatibleException) {
            end(Scanned.Unable)
        } catch (e: UnavailableUserDeclinedInstallationException) {
            end(Scanned.Failed("Para medir o ambiente, aceite instalar o Google Play Services para RA."))
        } catch (e: Exception) {
            end(Scanned.Failed("O medidor não abriu: ${e.message ?: e.javaClass.simpleName}"))
        }
    }

    /** The page's camera takes a moment to let go. */
    private fun wake(tries: Int) {
        if (ended || isFinishing) return
        try {
            session!!.resume()
            awake = true
            view.onResume()
        } catch (e: CameraNotAvailableException) {
            if (tries < 12) view.postDelayed({ wake(tries + 1) }, 250) else end(Scanned.Failed("A câmera está ocupada. Feche outros apps que usam a câmera e tente de novo."))
        }
    }

    override fun onPause() {
        super.onPause()
        awake = false
        view.onPause() // the drawing stops before the camera does
        session?.pause()
    }

    override fun onDestroy() {
        end(Scanned.Left)
        work.shutdown()
        val s = session
        session = null
        s?.close()
        super.onDestroy()
    }

    private fun finishScan() {
        done.isEnabled = false
        hint.text = "Montando a maquete"
        work.execute {
            val out = try { Scanned.Room(RoomMesh.json(RoomMesh.light(room.mesh(), MOST))) } catch (e: Exception) { Scanned.Failed("A maquete falhou: ${e.message}") }
            runOnUiThread { end(out) }
        }
    }

    private fun end(how: Scanned) {
        if (ended) return
        ended = true
        onEnd?.invoke(how)
        onEnd = null
        finish()
    }

    // From here on, the drawing thread.
    private var camera = 0
    private var back = 0
    private var net = 0
    private var buffer = 0
    private var corners = 0
    private var sized = false
    private var wide = 1
    private var tall = 1
    private var told = ""
    private var toldAt = 0L
    private var lastDepth = 0L
    private val poses = ArrayDeque<Pair<Long, FloatArray>>()
    private val square = floats(floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f))
    private val cut = floats(FloatArray(8))
    private val look = FloatArray(16)
    private val lens = FloatArray(16)

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        val ids = IntArray(1)
        GLES30.glGenTextures(1, ids, 0)
        camera = ids[0]
        GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camera)
        for (p in intArrayOf(GLES30.GL_TEXTURE_MIN_FILTER, GLES30.GL_TEXTURE_MAG_FILTER)) GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, p, GLES30.GL_LINEAR)
        for (p in intArrayOf(GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_TEXTURE_WRAP_T)) GLES30.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, p, GLES30.GL_CLAMP_TO_EDGE)
        GLES30.glGenBuffers(1, ids, 0)
        buffer = ids[0]
        corners = 0
        fresh = newest
        back = program(BACK_V, BACK_F)
        net = program(NET_V, NET_F)
        GLES30.glClearColor(0f, 0f, 0f, 1f)
    }

    override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) {
        GLES30.glViewport(0, 0, w, h)
        wide = w
        tall = h
        sized = false
    }

    override fun onDrawFrame(gl: GL10?) {
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT or GLES30.GL_DEPTH_BUFFER_BIT)
        val s = session ?: return
        if (!awake) return
        try {
            if (!sized) {
                @Suppress("DEPRECATION") s.setDisplayGeometry(windowManager.defaultDisplay.rotation, wide, tall)
                sized = true
            }
            s.setCameraTextureName(camera)
            val frame = s.update()
            if (frame.timestamp == 0L) return
            drawCamera(frame)
            val cam = frame.camera
            tell(if (cam.trackingState == TrackingState.TRACKING) null else cam.trackingFailureReason)
            if (cam.trackingState != TrackingState.TRACKING) return
            poses.addLast(frame.timestamp to FloatArray(16).also { cam.pose.toMatrix(it, 0) })
            if (poses.size > 40) poses.removeFirst()
            measure(frame)
            fresh?.let { fresh = null; upload(it) }
            cam.getViewMatrix(look, 0)
            cam.getProjectionMatrix(lens, 0, 0.05f, 30f)
            drawNet()
        } catch (e: Exception) {
            runOnUiThread { end(Scanned.Failed("A medição parou: ${e.message ?: e.javaClass.simpleName}")) }
        }
    }

    private fun drawCamera(frame: Frame) {
        square.rewind(); cut.rewind()
        frame.transformCoordinates2d(Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES, square, Coordinates2d.TEXTURE_NORMALIZED, cut)
        square.rewind(); cut.rewind()
        GLES30.glDisable(GLES30.GL_DEPTH_TEST)
        GLES30.glDisable(GLES30.GL_BLEND)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, 0)
        GLES30.glUseProgram(back)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        GLES30.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camera)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glEnableVertexAttribArray(1)
        GLES30.glVertexAttribPointer(0, 2, GLES30.GL_FLOAT, false, 0, square)
        GLES30.glVertexAttribPointer(1, 2, GLES30.GL_FLOAT, false, 0, cut)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLE_STRIP, 0, 4)
    }

    /** One new depth picture at a time goes to the mesher, with where the camera was when it was taken. */
    private fun measure(frame: Frame) {
        if (busy.get()) return
        try {
            frame.acquireRawDepthImage16Bits().use { d ->
                if (d.timestamp == lastDepth) return
                frame.acquireRawDepthConfidenceImage().use { c ->
                    lastDepth = d.timestamp
                    val pose = poses.minByOrNull { abs(it.first - d.timestamp) }!!.second
                    val lensOf = frame.camera.textureIntrinsics
                    val (w, h) = d.width to d.height
                    val (focal, middle) = lensOf.focalLength to lensOf.principalPoint
                    val kx = w / lensOf.imageDimensions[0].toFloat()
                    val ky = h / lensOf.imageDimensions[1].toFloat()
                    val depth = shorts(d, w, h)
                    val sure = bytes(c, w, h)
                    val at = now
                    busy.set(true)
                    work.execute {
                        try {
                            room.add(depth, sure, w, h, focal[0] * kx, focal[1] * ky, middle[0] * kx, middle[1] * ky, pose, at)
                            if (at - drawn > 0.3f) { drawn = at; val m = room.mesh(); newest = m; fresh = m }
                        } finally {
                            busy.set(false)
                        }
                    }
                }
            }
        } catch (e: NotYetAvailableException) {
            // The first pictures come once the phone has moved a little.
        }
    }
    private var drawn = -1f // the mesher's thread

    private fun shorts(i: Image, w: Int, h: Int): ShortArray {
        val p = i.planes[0]
        val b = p.buffer.order(ByteOrder.nativeOrder())
        return ShortArray(w * h) { b.getShort(it / w * p.rowStride + it % w * p.pixelStride) }
    }
    private fun bytes(i: Image, w: Int, h: Int): ByteArray {
        val p = i.planes[0]
        return ByteArray(w * h) { p.buffer.get(it / w * p.rowStride + it % w * p.pixelStride) }
    }

    /** Four numbers a corner: where it is and when it was born. */
    private fun upload(m: Mesh) {
        val b = ByteBuffer.allocateDirect(m.faces.size * 16).order(ByteOrder.nativeOrder()).asFloatBuffer()
        for (i in m.faces) { b.put(m.points, i * 3, 3); b.put(m.born[i]) }
        b.rewind()
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, buffer)
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, m.faces.size * 16, b, GLES30.GL_STREAM_DRAW)
        corners = m.faces.size
    }

    private fun drawNet() {
        if (corners == 0) return
        GLES30.glUseProgram(net)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(net, "look"), 1, false, look, 0)
        GLES30.glUniformMatrix4fv(GLES30.glGetUniformLocation(net, "lens"), 1, false, lens, 0)
        GLES30.glUniform1f(GLES30.glGetUniformLocation(net, "now"), now)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, buffer)
        GLES30.glEnableVertexAttribArray(0)
        GLES30.glEnableVertexAttribArray(1)
        GLES30.glVertexAttribPointer(0, 3, GLES30.GL_FLOAT, false, 16, 0)
        GLES30.glVertexAttribPointer(1, 1, GLES30.GL_FLOAT, false, 16, 12)
        GLES30.glEnable(GLES30.GL_DEPTH_TEST)
        GLES30.glDepthFunc(GLES30.GL_LEQUAL)
        // First only the depth, so what is behind a sofa stays behind it; then the see-through triangles.
        GLES30.glColorMask(false, false, false, false)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, corners)
        GLES30.glColorMask(true, true, true, true)
        GLES30.glEnable(GLES30.GL_BLEND)
        GLES30.glBlendFunc(GLES30.GL_SRC_ALPHA, GLES30.GL_ONE_MINUS_SRC_ALPHA)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, corners)
    }

    private fun tell(lost: TrackingFailureReason?) {
        val n = newest.faces.size / 3
        val text = when (lost) {
            null -> if (n == 0) "Mova o celular devagar para os lados." else "$n triângulos. Passe pelas partes que ainda não têm malha."
            TrackingFailureReason.INSUFFICIENT_LIGHT -> "Está escuro. Acenda a luz."
            TrackingFailureReason.EXCESSIVE_MOTION -> "Rápido demais. Mova mais devagar."
            TrackingFailureReason.INSUFFICIENT_FEATURES -> "Aponte para algo com mais detalhes, não uma parede lisa."
            else -> "Mova o celular devagar para os lados."
        }
        val t = SystemClock.elapsedRealtime()
        if (text == told || t - toldAt < 600) return
        told = text
        toldAt = t
        runOnUiThread {
            if (ended || hint.text == "Montando a maquete") return@runOnUiThread
            hint.text = text
            if (n >= ENOUGH) { done.isEnabled = true; done.alpha = 1f }
        }
    }

    private fun program(v: String, f: String): Int {
        val p = GLES30.glCreateProgram()
        for ((kind, code) in listOf(GLES30.GL_VERTEX_SHADER to v, GLES30.GL_FRAGMENT_SHADER to f)) {
            val s = GLES30.glCreateShader(kind)
            GLES30.glShaderSource(s, code)
            GLES30.glCompileShader(s)
            GLES30.glAttachShader(p, s)
        }
        GLES30.glLinkProgram(p)
        val ok = IntArray(1)
        GLES30.glGetProgramiv(p, GLES30.GL_LINK_STATUS, ok, 0)
        check(ok[0] != 0) { "desenho: ${GLES30.glGetProgramInfoLog(p)}" }
        return p
    }
    private fun floats(a: FloatArray): FloatBuffer = ByteBuffer.allocateDirect(a.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().put(a).apply { rewind() }

    companion object {
        private const val MOST = 1800 // triangles in the model that is kept: it also turns on the TV
        private const val ENOUGH = 300
        private var onEnd: ((Scanned) -> Unit)? = null

        fun open(from: Context, then: (Scanned) -> Unit) {
            onEnd = then
            from.startActivity(android.content.Intent(from, RoomScanActivity::class.java))
        }

        private const val BACK_V = """#version 300 es
layout(location=0) in vec2 at; layout(location=1) in vec2 cut; out vec2 uv;
void main(){ uv = cut; gl_Position = vec4(at, 0.0, 1.0); }"""
        private const val BACK_F = """#version 300 es
#extension GL_OES_EGL_image_external_essl3 : require
precision mediump float;
uniform samplerExternalOES picture; in vec2 uv; out vec4 color;
void main(){ color = vec4(texture(picture, uv).rgb * 0.82, 1.0); }"""
        // Each triangle shows its three edges; a new one flashes white and settles into blue.
        private const val NET_V = """#version 300 es
precision highp float;
layout(location=0) in vec3 at; layout(location=1) in float born;
uniform mat4 look, lens; uniform float now; out vec3 edge; out vec3 place; out float flash;
void main(){
  int i = gl_VertexID % 3; edge = vec3(i == 0, i == 1, i == 2);
  vec4 p = look * vec4(at, 1.0); place = p.xyz; flash = clamp(1.0 - (now - born) / 1.2, 0.0, 1.0);
  gl_Position = lens * p;
}"""
        private const val NET_F = """#version 300 es
precision highp float;
in vec3 edge; in vec3 place; in float flash; out vec4 color;
void main(){
  vec3 w = fwidth(edge); vec3 a = smoothstep(w * 1.1, w * 2.6, edge);
  float line = 1.0 - min(min(a.x, a.y), a.z);
  float front = abs(normalize(cross(dFdx(place), dFdy(place))).z);
  float far = clamp(1.25 - length(place) / 6.0, 0.3, 1.0);
  vec3 blue = mix(vec3(0.04, 0.22, 0.85), vec3(0.12, 0.50, 1.0), front);
  color = vec4(mix(mix(blue, vec3(0.72, 0.92, 1.0), line), vec3(1.0), flash * 0.8), min(1.0, mix(0.34, 1.0, line) + flash * 0.4) * far);
}"""
    }
}
