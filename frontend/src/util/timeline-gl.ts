/*
 Draws the relays of the timeline video with WebGL 2, so a phone can show tens of thousands of dots at 60 frames per
 second. Each chunk of data (a month) is uploaded once. Per frame only a few numbers change, and the GPU works out
 which relays are online and how strongly they show: every relay's opacity is a weighted average of the days around
 the current point in time, so relays fade in and out instead of jumping.
 */

const vertexShader = `#version 300 es
in vec2 aHigh;
in vec2 aLow;
in float aType;
in uint aDays;
uniform vec2 uOriginHigh;
uniform vec2 uOriginLow;
uniform float uScale;
uniform vec2 uViewport;
uniform float uPointSize;
uniform float uTime;
uniform float uWindow;
uniform float uWeightSum;
uniform uint uAvailable;
uniform vec3 uColors[3];
uniform vec3 uVisible;
out vec4 vColor;

void main() {
    int type = int(aType + 0.5);
    float visible = type == 0 ? uVisible.x : type == 1 ? uVisible.y : uVisible.z;
    float weight = 0.0;
    int first = max(0, int(ceil(uTime - uWindow)));
    int last = min(31, int(floor(uTime + uWindow)));
    for (int day = first; day <= last; day++) {
        uint bit = 1u << uint(day);
        if ((uAvailable & bit) == 0u || (aDays & bit) == 0u) continue;
        weight += 1.0 - abs(float(day) - uTime) / uWindow;
    }
    float alpha = visible * clamp(weight / uWeightSum, 0.0, 1.0);
    // Split into high and low parts, so positions stay exact when zoomed in far
    vec2 pixel = ((aHigh - uOriginHigh) + (aLow - uOriginLow)) * uScale;
    gl_Position = alpha <= 0.0
        ? vec4(2.0, 2.0, 0.0, 1.0)
        : vec4(pixel.x / uViewport.x * 2.0 - 1.0, 1.0 - pixel.y / uViewport.y * 2.0, 0.0, 1.0);
    gl_PointSize = uPointSize;
    vColor = vec4(uColors[type], alpha);
}`

const fragmentShader = `#version 300 es
precision mediump float;
in vec4 vColor;
out vec4 outColor;

void main() {
    float distance = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float edge = 1.0 - smoothstep(0.75, 1.0, distance);
    float alpha = vColor.a * edge;
    outColor = vec4(vColor.rgb * alpha, alpha);
}`

/**
 * Relays as Web Mercator positions (0 to 1, like Leaflet's world pixels divided by 256 * 2^zoom), types (0 other,
 * 1 guard, 2 exit) and a bitmask per relay of the days (bit n = day n + 1 of the month) it was online.
 */
export interface GlChunkData {
    x: Float64Array
    y: Float64Array
    types: Uint8Array
    days: Uint32Array
}

export interface GlChunkDraw {
    key: string
    /** The current point in time in days, relative to the first day of the chunk (0 = noon of day 1) */
    time: number
    /** Bitmask of the days of the chunk that have data, days without data are left out of the average */
    available: number
}

export interface GlFrame {
    chunks: GlChunkDraw[]
    /** Half width of the averaged time window in days, the larger the softer relays fade */
    window: number
    /** Sum of the weights of all days with data in the window, over all chunks */
    weightSum: number
    /** World position of the top left corner of the canvas (0 to 1) */
    originX: number
    originY: number
    /** Size of the world in CSS pixels at the current zoom */
    scale: number
    /** Colors of other, guard and exit relays as #rrggbb, and whether each is shown */
    colors: [string, string, string]
    visible: [boolean, boolean, boolean]
}

interface GlChunk {
    vao: WebGLVertexArrayObject
    buffers: WebGLBuffer[]
    count: number
}

const split = (value: number): [number, number] => {
    const high = Math.fround(value)
    return [high, value - high]
}

const toRgb = (hex: string): [number, number, number] => {
    const value = parseInt(hex.replace("#", ""), 16)
    return [(value >> 16 & 255) / 255, (value >> 8 & 255) / 255, (value & 255) / 255]
}

/**
 * The Web Mercator position (0 to 1) of a coordinate, like Leaflet's default projection
 */
export const mercator = (latitude: number, longitude: number): [number, number] => {
    const maxLatitude = 85.0511287798
    const lat = Math.max(Math.min(latitude, maxLatitude), -maxLatitude) * Math.PI / 180
    return [(longitude + 180) / 360, (1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2]
}

export class TimelineGlRenderer {
    private readonly gl: WebGL2RenderingContext
    private readonly program: WebGLProgram
    private readonly uniforms: Record<string, WebGLUniformLocation | null> = {}
    private readonly chunks = new Map<string, GlChunk>()

    /**
     * @throws if the browser does not support WebGL 2
     */
    constructor(private readonly canvas: HTMLCanvasElement, private readonly pixelRatio: number, private readonly dotRadius: number) {
        const gl = canvas.getContext("webgl2", {premultipliedAlpha: true, antialias: false})
        if (!gl) throw new Error("WebGL 2 is not supported")
        this.gl = gl
        const program = gl.createProgram()
        for (const [type, source] of [[gl.VERTEX_SHADER, vertexShader], [gl.FRAGMENT_SHADER, fragmentShader]] as const) {
            const shader = gl.createShader(type)!
            gl.shaderSource(shader, source)
            gl.compileShader(shader)
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? "Shader error")
            gl.attachShader(program, shader)
        }
        gl.linkProgram(program)
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "Link error")
        this.program = program
        for (const name of ["uOriginHigh", "uOriginLow", "uScale", "uViewport", "uPointSize", "uTime", "uWindow",
            "uWeightSum", "uAvailable", "uColors", "uVisible"]) {
            this.uniforms[name] = gl.getUniformLocation(program, name)
        }
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    }

    has(key: string): boolean {
        return this.chunks.has(key)
    }

    upload(key: string, data: GlChunkData): void {
        if (this.chunks.has(key)) return
        const gl = this.gl
        const count = data.types.length
        const high = new Float32Array(count * 2)
        const low = new Float32Array(count * 2)
        for (let i = 0; i < count; i++) {
            [high[2 * i], low[2 * i]] = split(data.x[i]);
            [high[2 * i + 1], low[2 * i + 1]] = split(data.y[i])
        }
        const vao = gl.createVertexArray()
        gl.bindVertexArray(vao)
        const buffers: WebGLBuffer[] = []
        const attribute = (name: string, values: ArrayBufferView, size: number, integer: boolean) => {
            const location = gl.getAttribLocation(this.program, name)
            const buffer = gl.createBuffer()
            buffers.push(buffer)
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
            gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW)
            gl.enableVertexAttribArray(location)
            if (integer) gl.vertexAttribIPointer(location, size, gl.UNSIGNED_INT, 0, 0)
            else gl.vertexAttribPointer(location, size, values instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.FLOAT, false, 0, 0)
        }
        attribute("aHigh", high, 2, false)
        attribute("aLow", low, 2, false)
        attribute("aType", data.types, 1, false)
        attribute("aDays", data.days, 1, true)
        gl.bindVertexArray(null)
        this.chunks.set(key, {vao, buffers, count})
        // Keeps GPU memory bounded, the oldest chunks are dropped first
        while (this.chunks.size > 48) this.remove(this.chunks.keys().next().value!)
    }

    remove(key: string): void {
        const chunk = this.chunks.get(key)
        if (!chunk) return
        this.gl.deleteVertexArray(chunk.vao)
        chunk.buffers.forEach(buffer => this.gl.deleteBuffer(buffer))
        this.chunks.delete(key)
    }

    /** Matches the canvas to its size on screen, call when the map is resized */
    resize(width: number, height: number): void {
        this.canvas.width = Math.round(width * this.pixelRatio)
        this.canvas.height = Math.round(height * this.pixelRatio)
    }

    draw(frame: GlFrame): void {
        const gl = this.gl
        gl.viewport(0, 0, this.canvas.width, this.canvas.height)
        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        if (frame.weightSum <= 0) return
        gl.useProgram(this.program)
        const u = this.uniforms
        const [originXHigh, originXLow] = split(frame.originX)
        const [originYHigh, originYLow] = split(frame.originY)
        gl.uniform2f(u.uOriginHigh, originXHigh, originYHigh)
        gl.uniform2f(u.uOriginLow, originXLow, originYLow)
        gl.uniform1f(u.uScale, frame.scale)
        gl.uniform2f(u.uViewport, this.canvas.width / this.pixelRatio, this.canvas.height / this.pixelRatio)
        gl.uniform1f(u.uPointSize, this.dotRadius * 2 * this.pixelRatio + 1)
        gl.uniform1f(u.uWindow, frame.window)
        gl.uniform1f(u.uWeightSum, frame.weightSum)
        gl.uniform3fv(u.uColors, frame.colors.flatMap(toRgb))
        gl.uniform3f(u.uVisible, ...frame.visible.map(shown => shown ? 1 : 0) as [number, number, number])
        for (const chunkDraw of frame.chunks) {
            const chunk = this.chunks.get(chunkDraw.key)
            if (!chunk) continue
            gl.uniform1f(u.uTime, chunkDraw.time)
            gl.uniform1ui(u.uAvailable, chunkDraw.available >>> 0)
            gl.bindVertexArray(chunk.vao)
            gl.drawArrays(gl.POINTS, 0, chunk.count)
        }
        gl.bindVertexArray(null)
    }

    dispose(): void {
        [...this.chunks.keys()].forEach(key => this.remove(key))
        this.gl.deleteProgram(this.program)
    }
}
