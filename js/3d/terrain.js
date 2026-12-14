"use strict";


// x, y, z, u, v
const HEIGHTMAP_STRIDE_SIZE = 5 * 4

var terrainRenderer;
class TerrainRenderer extends Initializable {
    indices = null;
    TERRAINSEGMENT_SIZE = 128;
    TERRAINSEGMENT_LODSIZE = [129, 65, 33, 17];
    TERRAINSEGMENT_LODSTEP = [1, 2, 4, 8];
    TERRAINSEGMENT_LODSCALE = [1, 2, 4, 8];
    TERRAINSEGMENT_LODINDEXSIZE = [];

    mapTexture = null;
    dodTexture = null;
    splatArrayTexture = null;
    detailArrayTexture = null;
    usingRealTerrain = false;
    hasDodPolygons = false;
    detailReady = false;
    _dodBuiltSignature = null;
    _builtDetailSig = null;
    detailLayerRepeats = new Float32Array(6);
    detailActiveMask = 0;
    terrainProgram = null;

    gpu_verticesCoords = null;
    gpu_textureCoords = null;
    //gpu_verticesNormal = null;

    gpu_projectionMatrix = null;
    gpu_viewMatrix = null;
    gpu_uSampler = null;
    gpu_uDodSampler = null;
    gpu_uUseDodOverlay = null;
    gpu_uSplatArray = null;
    gpu_uDetailArray = null;
    gpu_uCameraPos = null;
    gpu_uLayerRepeats = null;
    gpu_uActiveMask = null;
    gpu_uUseDetail = null;

    segments = [];

    constructor() {
        super();

        for (let i = 0; i < this.TERRAINSEGMENT_LODSIZE.length; i++)
            this.TERRAINSEGMENT_LODINDEXSIZE.push(this._getElementCount(this.TERRAINSEGMENT_LODSIZE[i]))
        this.dataReady = true;
    }

    getIsDataReady() {
        const hasTerrainTexture = (typeof TerrainImage !== "undefined" && TerrainImage != null)
            || (typeof TerrainImageFailed !== "undefined" && TerrainImageFailed && MapImage != null);
        return hasTerrainTexture && heightmap.initialized;
    }

    init() {
        if (this.initialized)
            return true;

        const gl = renderer3d.gl;

        this._createIndicesBuffers(gl);
        this._loadMapImageAsTexture();
        this._initPlaceholderDetailTextures(gl);
        this.updateDodOverlay();
        this._createProgram();
        this._createSegments();
        this.initialized = true;
        this.tryInitDetailResources(true);
        return true;
    }

    _initPlaceholderDetailTextures(gl) {
        this.detailReady = false;
        this._builtDetailSig = null;
        this.detailActiveMask = 0;

        const dummyPixel = new Uint8Array([128, 128, 128, 255]);
        if (!this.splatArrayTexture) {
            this.splatArrayTexture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.splatArrayTexture);
            gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1, 1, 1);
            gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dummyPixel);
            gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }
        if (!this.detailArrayTexture) {
            this.detailArrayTexture = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detailArrayTexture);
            gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1, 1, 1);
            gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dummyPixel);
            gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    }

    _createProgram() {
        // Vertex shader
        const vsSource = `#version 300 es
            in vec4 aVertexPosition;
            in vec2 aTextureUV;

            uniform mat4 uViewMatrix;
            uniform mat4 uProjectionMatrix;
            out highp vec2 vTextureCoord;
            out highp vec3 vWorldPos;
            out lowp vec3 vLighting;

            void main(void) {
              gl_Position = uProjectionMatrix * uViewMatrix * aVertexPosition;
              vTextureCoord = aTextureUV;
              vWorldPos = aVertexPosition.xyz;
            }
          `;
        // Pixel shader
        const fsSource = `#version 300 es
            precision highp float;
            precision highp int;
            precision mediump sampler2DArray;
            precision highp sampler2DShadow;

            in highp vec2 vTextureCoord;
            in highp vec3 vWorldPos;
            in lowp vec3 vLighting;

            uniform sampler2D uSampler;
            uniform sampler2D uDodSampler;
            uniform int uUseDodOverlay;
            uniform int uRtsFogActive;
            uniform sampler2D uRtsFogTex;
            uniform float uRtsFogHalfMap;
            uniform int uRtsFogWhite;

            uniform sampler2DArray uSplatArray;
            uniform sampler2DArray uDetailArray;
            uniform vec3 uCameraPos;
            uniform float uLayerRepeats[6];
            uniform int uActiveMask;
            uniform int uUseDetail;

            uniform mat4 uLightSpaceMatrix;
            uniform sampler2DShadow uShadowMap;
            uniform int uUseShadows;
            uniform vec3 uSunDir;
            uniform int uUsePrReflections;

            out vec4 fragColor;

            float sampleTerrainShadow(vec3 worldPos) {
              vec4 ls = uLightSpaceMatrix * vec4(worldPos + vec3(0.0, 0.08, 0.0), 1.0);
              vec3 proj = (ls.xyz / ls.w) * 0.5 + 0.5;
              if (proj.x <= 0.002 || proj.x >= 0.998 || proj.y <= 0.002 || proj.y >= 0.998 || proj.z <= 0.0 || proj.z >= 1.0) {
                return 1.0;
              }
              float edge = min(min(proj.x, 1.0 - proj.x), min(proj.y, 1.0 - proj.y));
              float edgeFade = smoothstep(0.0, 0.12, edge);
              float zRef = proj.z - 0.00024;
              // Crisp 3-tap rotated Poisson PCF (hardware LINEAR 2x2 PCF per tap = 12x effective samples)
              float ang = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
              float ca = cos(ang), sa = sin(ang);
              mat2 rot = mat2(ca, -sa, sa, ca);
              const float rad = 1.05 / 2048.0;
              float s = texture(uShadowMap, vec3(proj.xy + (rot * vec2( 0.86,  0.25)) * rad, zRef));
              s += texture(uShadowMap, vec3(proj.xy + (rot * vec2(-0.65,  0.62)) * rad, zRef));
              s += texture(uShadowMap, vec3(proj.xy + (rot * vec2(-0.20, -0.88)) * rad, zRef));
              s *= 0.3333333;
              return mix(1.0, s, edgeFade);
            }

            float hash21(vec2 p) {
              p = fract(p * vec2(123.34, 456.21));
              p += dot(p, p + 45.32);
              return fract(p.x * p.y);
            }

            float valueNoise(vec2 p) {
              vec2 i = floor(p);
              vec2 f = fract(p);
              vec2 u = f * f * (3.0 - 2.0 * f);
              float a = hash21(i);
              float b = hash21(i + vec2(1.0, 0.0));
              float c = hash21(i + vec2(0.0, 1.0));
              float d = hash21(i + vec2(1.0, 1.0));
              return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
            }

            void main() {
              vec4 baseColor = texture(uSampler, vTextureCoord);

              float detailLuma = 0.5;
              float detailWeight = 0.0;
              if (uUseDetail == 1) {
                vec2 uvDx = dFdx(vTextureCoord);
                vec2 uvDy = dFdy(vTextureCoord);
                float dist = distance(vWorldPos, uCameraPos);
                float detailFade = 1.0 - smoothstep(140.0, 460.0, dist);
                if (detailFade > 0.004) {
                  vec3 splat0 = texture(uSplatArray, vec3(vTextureCoord, 0.0)).rgb;
                  vec3 splat1 = texture(uSplatArray, vec3(vTextureCoord, 1.0)).rgb;
                  float w[6];
                  w[0] = splat0.r;
                  w[1] = splat0.g;
                  w[2] = splat0.b;
                  w[3] = splat1.r;
                  w[4] = splat1.g;
                  w[5] = splat1.b;

                  // Dual-octave anti-tiling close up (<95m); single fetch at mid-range saves 50% anisotropic array lookups
                  const mat2 rotMat = mat2(0.7986355, -0.6018150, 0.6018150, 0.7986355);
                  const float macroScale = 0.29;
                  bool useMacroOctave = (dist < 95.0);
                  vec2 rotUv = useMacroOctave ? (rotMat * vTextureCoord) : vec2(0.0);
                  vec2 rotDx = useMacroOctave ? (rotMat * uvDx) : vec2(0.0);
                  vec2 rotDy = useMacroOctave ? (rotMat * uvDy) : vec2(0.0);
                  float macroMix = useMacroOctave ? mix(0.32, 0.50, smoothstep(22.0, 92.0, dist)) : 0.0;

                  vec3 accumDetail = vec3(0.0);
                  float weightSum = 0.0;
                  for (int i = 0; i < 6; i++) {
                    int bit = 1 << i;
                    float wi = w[i];
                    if ((uActiveMask & bit) != 0 && wi > 0.06) {
                      float rep = uLayerRepeats[i];
                      vec3 dFine = textureGrad(
                        uDetailArray,
                        vec3(vTextureCoord * rep, float(i)),
                        uvDx * rep,
                        uvDy * rep
                      ).rgb;
                      vec3 d = dFine;
                      if (useMacroOctave) {
                        float repM = rep * macroScale;
                        vec3 dMacro = textureGrad(
                          uDetailArray,
                          vec3(rotUv * repM, float(i)),
                          rotDx * repM,
                          rotDy * repM
                        ).rgb;
                        d = mix(dFine, dMacro, macroMix);
                      }
                      accumDetail += d * wi;
                      weightSum += wi;
                    }
                  }
                  if (weightSum > 0.01) {
                    vec3 blendedDetail = accumDetail / weightSum;
                    detailLuma = dot(blendedDetail, vec3(0.299, 0.587, 0.114));
                    detailWeight = detailFade;
                    // Subtle low-frequency procedural variation (40m-110m) breaks up flat plains
                    float nMacro = valueNoise(vWorldPos.xz * 0.014) * 0.65 + valueNoise(vWorldPos.xz * 0.037 + 13.7) * 0.35;
                    float macroVar = mix(0.955, 1.045, nMacro);
                    vec3 modulated = clamp(baseColor.rgb * (blendedDetail * 2.0) * macroVar, 0.0, 1.0);
                    baseColor.rgb = mix(baseColor.rgb, modulated, detailFade);
                  }
                }
              }

              if (uUsePrReflections == 1) {
                vec3 dpx = dFdx(vWorldPos);
                vec3 dpy = dFdy(vWorldPos);
                vec3 tNorm = cross(dpx, dpy);
                float tLen = length(tNorm);
                tNorm = (tLen > 1e-5) ? (tNorm / tLen) : vec3(0.0, 1.0, 0.0);
                if (tNorm.y < 0.0) tNorm = -tNorm;

                // Subtle micro-relief shading from detail texture derivatives (TerrainShader_Shared.fxh style)
                if (detailWeight > 0.01) {
                  float dlx = dFdx(detailLuma);
                  float dly = dFdy(detailLuma);
                  vec3 microBump = normalize(vec3(-dlx * 3.5, 1.0, -dly * 3.5));
                  tNorm = normalize(mix(tNorm, normalize(tNorm + vec3(microBump.x, 0.0, microBump.z) * 0.45), detailWeight));
                }

                vec3 sunDir = normalize(uSunDir);
                float halfNL = dot(tNorm, sunDir) * 0.5 + 0.5;
                float slopeShade = mix(0.90, 1.10, halfNL * halfNL);
                baseColor.rgb *= slopeShade;

                // Grazing sun-slope sheen on ridges & damp soil
                vec3 V = normalize(uCameraPos - vWorldPos);
                vec3 H = normalize(sunDir + V);
                float fres = pow(1.0 - max(dot(tNorm, V), 0.0), 4.0);
                float spec = pow(max(dot(tNorm, H), 0.0), 18.0) * max(dot(tNorm, sunDir), 0.0);
                float lumaBase = dot(baseColor.rgb, vec3(0.299, 0.587, 0.114));
                baseColor.rgb += vec3(0.98, 0.94, 0.85) * (spec * 0.09 * smoothstep(0.12, 0.55, lumaBase));
                baseColor.rgb += vec3(0.55, 0.65, 0.78) * (fres * 0.055 * (0.4 + 0.6 * lumaBase));
                baseColor.rgb = clamp(baseColor.rgb, 0.0, 1.0);
              }

              if (uUseShadows == 1) {
                float sh = sampleTerrainShadow(vWorldPos);
                // Luminance-aware soft blend: avoids double-darkening PR's baked terrain shadows
                // while keeping dynamic shadows visible on sunlit ground (vehicles, soldiers, structures).
                float luma = dot(baseColor.rgb, vec3(0.299, 0.587, 0.114));
                float sunlitWeight = smoothstep(0.18, 0.52, luma);
                float minShadow = mix(0.92, 0.72, sunlitWeight);
                baseColor.rgb *= mix(minShadow, 1.0, sh);
              }

              if (uUseDodOverlay == 1) {
                vec4 dod = texture(uDodSampler, vTextureCoord);
                if (dod.a > 0.004) {
                  vec3 dodColor = dod.rgb / max(dod.a, 0.004);
                  baseColor.rgb = mix(baseColor.rgb, dodColor, 0.22 * dod.a);
                }
              }
              if (uRtsFogActive == 1) {
                vec2 fuv = (vec2(vWorldPos.x, -vWorldPos.z) + uRtsFogHalfMap) / (uRtsFogHalfMap * 2.0);
                float vis = texture(uRtsFogTex, clamp(fuv, 0.0, 1.0)).r;
                vec3 fogTint = (uRtsFogWhite == 1) ? vec3(0.86, 0.90, 0.94) : vec3(0.03, 0.04, 0.06);
                float fogAmt = (1.0 - vis) * ((uRtsFogWhite == 1) ? 0.46 : 0.62);
                baseColor.rgb = mix(baseColor.rgb, fogTint, fogAmt);
              }
              fragColor = baseColor;
            }`;
        const gl = renderer3d.gl;

        const terrainProgram = gl.createProgram();
        gl.attachShader(terrainProgram, renderer3d.loadShader(gl.VERTEX_SHADER, vsSource));
        gl.attachShader(terrainProgram, renderer3d.loadShader(gl.FRAGMENT_SHADER, fsSource));
        gl.linkProgram(terrainProgram);

        if (!gl.getProgramParameter(terrainProgram, gl.LINK_STATUS)) {
            alert('Unable to initialize the shader program: ' + gl.getProgramInfoLog(terrainProgram));
            return null;
        }

        this.terrainProgram = terrainProgram;
        this.gpu_verticesCoords = gl.getAttribLocation(terrainProgram, 'aVertexPosition');
        this.gpu_textureCoords = gl.getAttribLocation(terrainProgram, 'aTextureUV');
        //this.gpu_verticesNormal = gl.getAttribLocation(terrainProgram, 'aVertexNormal');

        this.gpu_projectionMatrix = gl.getUniformLocation(terrainProgram, 'uProjectionMatrix');
        this.gpu_viewMatrix = gl.getUniformLocation(terrainProgram, 'uViewMatrix');
        this.gpu_uSampler = gl.getUniformLocation(terrainProgram, 'uSampler');
        this.gpu_uDodSampler = gl.getUniformLocation(terrainProgram, 'uDodSampler');
        this.gpu_uUseDodOverlay = gl.getUniformLocation(terrainProgram, 'uUseDodOverlay');
        this.gpu_uRtsFogActive = gl.getUniformLocation(terrainProgram, 'uRtsFogActive');
        this.gpu_uRtsFogTex = gl.getUniformLocation(terrainProgram, 'uRtsFogTex');
        this.gpu_uRtsFogHalfMap = gl.getUniformLocation(terrainProgram, 'uRtsFogHalfMap');
        this.gpu_uRtsFogWhite = gl.getUniformLocation(terrainProgram, 'uRtsFogWhite');
        this.gpu_uSplatArray = gl.getUniformLocation(terrainProgram, 'uSplatArray');
        this.gpu_uDetailArray = gl.getUniformLocation(terrainProgram, 'uDetailArray');
        this.gpu_uCameraPos = gl.getUniformLocation(terrainProgram, 'uCameraPos');
        this.gpu_uLayerRepeats = gl.getUniformLocation(terrainProgram, 'uLayerRepeats');
        this.gpu_uActiveMask = gl.getUniformLocation(terrainProgram, 'uActiveMask');
        this.gpu_uUseDetail = gl.getUniformLocation(terrainProgram, 'uUseDetail');
        this.gpu_uLightSpaceMatrix = gl.getUniformLocation(terrainProgram, 'uLightSpaceMatrix');
        this.gpu_uShadowMap = gl.getUniformLocation(terrainProgram, 'uShadowMap');
        this.gpu_uUseShadows = gl.getUniformLocation(terrainProgram, 'uUseShadows');
        this.gpu_uSunDir = gl.getUniformLocation(terrainProgram, 'uSunDir');
        this.gpu_uUsePrReflections = gl.getUniformLocation(terrainProgram, 'uUsePrReflections');

        console.log("TERRAIN: Compiled terrain shaders");
    }

    // Create coords for the vertices of the heightmap 
    _createSegments() {
        if (this.segments && this.segments.length > 0) {
            const gl = renderer3d.gl;
            if (gl) {
                for (const row of this.segments) {
                    for (const seg of row) {
                        if (seg.vaos) {
                            for (const v of seg.vaos) {
                                if (v) gl.deleteVertexArray(v);
                            }
                        }
                        if (seg.gpu_vertexBuffer) {
                            for (const buf of seg.gpu_vertexBuffer) gl.deleteBuffer(buf);
                        }
                    }
                }
            }
        }
        this.segments = [];

        // Adaptive segment count capped to 8x8 max (64 segments total)
        // Eliminates out-of-memory crashes on large 4km maps like Grozny!
        const segmentCount = Math.min(8, Math.max(4, Math.floor(heightmap.size / 128)));
        const span = heightmap.size / segmentCount;
        const lodScale = span / 128.0;

        for (let i = 0; i < segmentCount; i++) {
            const row = [];
            this.segments.push(row);
            const xstart = i * span;
            for (let j = 0; j < segmentCount; j++) {
                const zstart = j * span;
                row.push(new TerrainSegment(xstart, zstart, span, lodScale, 129));
            }
        }
        console.log("TERRAIN: initialized heightmap segments: " + segmentCount + "x" + segmentCount + " (Span: " + span + ", LodScale: " + lodScale + ")");
    }

    _configureTerrainSampler(gl, useAniso) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        if (useAniso) {
            const ext = gl.getExtension("EXT_texture_filter_anisotropic")
                || gl.getExtension("MOZ_EXT_texture_filter_anisotropic")
                || gl.getExtension("WEBKIT_EXT_texture_filter_anisotropic");
            if (ext) {
                const maxAniso = gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1;
                gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(16, maxAniso));
            }
        }
    }

    _resolveTerrainSourceImage(overrideImage) {
        const wantRealTerrain = (typeof options_RealTerrain === "undefined") ? true : !!options_RealTerrain;
        if (overrideImage) {
            const isReal = wantRealTerrain && (typeof TerrainImage !== "undefined" && overrideImage === TerrainImage);
            if (isReal) {
                return { img: overrideImage, isRealTerrain: true };
            }
            if (typeof TerrainImage === "undefined" || overrideImage !== TerrainImage) {
                return { img: overrideImage, isRealTerrain: false };
            }
        }
        if (wantRealTerrain && typeof TerrainImage !== "undefined" && TerrainImage != null) {
            return { img: TerrainImage, isRealTerrain: true };
        }
        const fallback = (typeof options_DrawDOD !== "undefined" && options_DrawDOD && typeof MapImageWithCombatArea !== "undefined" && MapImageWithCombatArea)
            ? MapImageWithCombatArea
            : MapImage;
        return { img: fallback, isRealTerrain: false };
    }

    _loadMapImageAsTexture() {
        const resolved = this._resolveTerrainSourceImage();
        if (!resolved.img) {
            console.error("TERRAIN: Called load texture for map when map isn't ready");
            return;
        }
        const gl = renderer3d.gl;
        if (!gl) return;

        this.mapTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.mapTexture);

        const level = 0;
        const internalFormat = gl.RGBA;
        const srcFormat = gl.RGBA;
        const srcType = gl.UNSIGNED_BYTE;
        gl.texImage2D(gl.TEXTURE_2D, level, internalFormat,
            srcFormat, srcType, resolved.img);
        gl.generateMipmap(gl.TEXTURE_2D);
        this._configureTerrainSampler(gl, true);
        this.usingRealTerrain = resolved.isRealTerrain;

        console.log("TERRAIN: Loaded " + (resolved.isRealTerrain ? "3D TerrainMaps WebP" : "2D fallback map") + " (" + resolved.img.width + "x" + resolved.img.height + ")");
    }

    updateMapTexture(sourceImage) {
        const resolved = this._resolveTerrainSourceImage(sourceImage);
        if (!resolved.img || !this.mapTexture || !this.initialized) return;
        const gl = renderer3d.gl;
        if (!gl) return;
        gl.bindTexture(gl.TEXTURE_2D, this.mapTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, resolved.img);
        gl.generateMipmap(gl.TEXTURE_2D);
        this._configureTerrainSampler(gl, true);
        this.usingRealTerrain = resolved.isRealTerrain;
    }

    updateDodOverlay() {
        const gl = renderer3d.gl;
        if (!gl) return;

        const list = (typeof currentDODList !== "undefined" && Array.isArray(currentDODList)) ? currentDODList : [];
        const sig = list.map((ca) => (ca.inverted | 0) + ":" + (ca.team | 0) + ":" + (ca.points ? ca.points.length : 0)).join(",")
            + "@" + (typeof MapSize !== "undefined" ? MapSize : 0);

        if (this.dodTexture && sig === this._dodBuiltSignature) {
            return;
        }

        if (!this.dodTexture) {
            this.dodTexture = gl.createTexture();
        }
        gl.bindTexture(gl.TEXTURE_2D, this.dodTexture);

        let hasPoly = false;
        if (typeof MapSize !== "undefined" && MapSize > 0 && list.length > 0) {
            const dodSize = 512;
            const scale = dodSize / 1024;
            const canvas = document.createElement("canvas");
            canvas.width = dodSize;
            canvas.height = dodSize;
            const ctx = canvas.getContext("2d");

            for (const ca of list) {
                if (ca.inverted == 1 || !ca.points || ca.points.length < 3) continue;
                if (ca.team == 0) ctx.fillStyle = "rgb(0, 0, 0)";
                else if (ca.team == 2) ctx.fillStyle = "rgb(255, 0, 0)";
                else ctx.fillStyle = "rgb(0, 0, 255)";

                ctx.beginPath();
                for (let idx = 0; idx < ca.points.length; idx++) {
                    const pt = ca.points[idx];
                    const px = ((pt[0] / MapSize) + 512) * scale;
                    const py = ((pt[1] / -MapSize) + 512) * scale;
                    if (idx === 0) ctx.moveTo(px, py);
                    else ctx.lineTo(px, py);
                }
                ctx.closePath();
                ctx.fill();
                hasPoly = true;
            }

            if (hasPoly) {
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
                gl.generateMipmap(gl.TEXTURE_2D);
                this._configureTerrainSampler(gl, false);
            }
        }

        if (!hasPoly) {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        }

        this.hasDodPolygons = hasPoly;
        this._dodBuiltSignature = sig;
    }

    _createIndicesBuffers() {
        if (this.indices != null)
            return;
        this.indices = [];

        const baseGridSize = this.TERRAINSEGMENT_LODSIZE[0]; // 129
        for (let i = 0; i < this.TERRAINSEGMENT_LODSIZE.length; i++) {
            const step = (this.TERRAINSEGMENT_LODSTEP && this.TERRAINSEGMENT_LODSTEP[i]) ? this.TERRAINSEGMENT_LODSTEP[i] : 1;
            this.indices.push(this._createIndicesBuffer(this.TERRAINSEGMENT_LODSIZE[i], step, baseGridSize));
        }
    }

    _createIndicesBuffer(size, step = 1, baseGridSize = 129) {
        const gl = renderer3d.gl;
        const indicesSize = this._getElementCount(size);
        const indices = new Uint16Array(indicesSize);
        let indicesIterator = 0;
        for (let i = 0; i < size - 1; i++) // row
        {
            const r0 = i * step;
            const r1 = (i + 1) * step;
            for (let j = 0; j < size; j++) { // columns
                const c = j * step;
                indices[indicesIterator++] = (r0 * baseGridSize + c);
                indices[indicesIterator++] = (r1 * baseGridSize + c);
            }

            // 2 degenerate vertices for next row, the last and the first of the lower row
            indices[indicesIterator++] = (r1 * baseGridSize + (size - 1) * step);
            indices[indicesIterator++] = (r1 * baseGridSize + 0);
        }

        console.assert(indicesIterator == indicesSize);

        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

        return buffer;
    }

    // How many indices do we need for a sizeXsize terrain segment
    _getElementCount(size) {
        return (size - 1) * (2 * size + 2);
    }

    _resizeDetailToCanvas(img, size) {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        return canvas;
    }

    tryInitDetailResources(fromInit = false) {
        if (!this.initialized || typeof renderer3d === "undefined" || !renderer3d.gl)
            return false;
        if (typeof MapName === "undefined" || !MapName || typeof TERRAIN_DETAIL_DB === "undefined" || !TERRAIN_DETAIL_DB)
            return false;
        if (typeof TerrainSplatImage === "undefined" || !TerrainSplatImage || !TerrainSplatImage.complete || TerrainSplatImage.naturalWidth <= 1)
            return false;

        const mapKey = MapName.toLowerCase();
        const meta = TERRAIN_DETAIL_DB[mapKey];
        if (!meta || !Array.isArray(meta.layers) || meta.layers.length === 0)
            return false;

        const layerImgs = new Array(6).fill(null);
        let readyMask = 0;
        let readyCount = 0;
        const imgsMap = (typeof TerrainDetailImages !== "undefined" && TerrainDetailImages) ? TerrainDetailImages : null;

        for (let i = 0; i < 6 && i < meta.layers.length; i++) {
            const lyr = meta.layers[i];
            if (!lyr || !lyr.tex) continue;
            const img = imgsMap ? imgsMap[lyr.tex] : null;
            if (!img || !img.complete)
                return false;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                layerImgs[i] = img;
                readyMask |= (1 << i);
                readyCount++;
            }
        }

        if (readyMask === 0)
            return false;

        const sig = `${mapKey}|${TerrainSplatImage.src}|${readyMask}|${readyCount}`;
        if (this.detailReady && this._builtDetailSig === sig)
            return true;

        const gl = renderer3d.gl;
        const splatW = TerrainSplatImage.naturalWidth || TerrainSplatImage.width;
        const splatH = TerrainSplatImage.naturalHeight || TerrainSplatImage.height;
        const halfW = Math.floor(splatW / 2);
        if (halfW <= 0 || splatH <= 0)
            return false;

        // Upload 2048x1024 atlas as 2-slice 1024x1024x2 TEXTURE_2D_ARRAY
        if (this.splatArrayTexture)
            gl.deleteTexture(this.splatArrayTexture);
        this.splatArrayTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.splatArrayTexture);
        const splatLevels = Math.floor(Math.log2(Math.max(halfW, splatH))) + 1;
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, splatLevels, gl.RGBA8, halfW, splatH, 2);

        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, splatW);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);

        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
        gl.texSubImage3D(
            gl.TEXTURE_2D_ARRAY, 0,
            0, 0, 0, halfW, splatH, 1,
            gl.RGBA, gl.UNSIGNED_BYTE, TerrainSplatImage
        );

        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, halfW);
        gl.texSubImage3D(
            gl.TEXTURE_2D_ARRAY, 0,
            0, 0, 1, halfW, splatH, 1,
            gl.RGBA, gl.UNSIGNED_BYTE, TerrainSplatImage
        );

        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);

        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);

        // Upload 6 detail layers into 512x512x6 TEXTURE_2D_ARRAY
        const detailSize = 512;
        const detailLevels = Math.floor(Math.log2(detailSize)) + 1;
        if (this.detailArrayTexture)
            gl.deleteTexture(this.detailArrayTexture);
        this.detailArrayTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detailArrayTexture);
        gl.texStorage3D(gl.TEXTURE_2D_ARRAY, detailLevels, gl.RGBA8, detailSize, detailSize, 6);

        this.detailLayerRepeats.fill(24.0);
        for (let i = 0; i < 6; i++) {
            const img = layerImgs[i];
            if (!img) continue;
            const src = (img.naturalWidth === detailSize && img.naturalHeight === detailSize)
                ? img
                : this._resizeDetailToCanvas(img, detailSize);
            gl.texSubImage3D(
                gl.TEXTURE_2D_ARRAY, 0,
                0, 0, i, detailSize, detailSize, 1,
                gl.RGBA, gl.UNSIGNED_BYTE, src
            );
            this.detailLayerRepeats[i] = Math.max(Number(meta.layers[i].repeat) || 24.0, 24.0);
        }

        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        const anisoExt = gl.getExtension('EXT_texture_filter_anisotropic')
            || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
        if (anisoExt) {
            const maxAniso = gl.getParameter(anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
            gl.texParameterf(gl.TEXTURE_2D_ARRAY, anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8.0, maxAniso));
        }
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);

        this.detailActiveMask = readyMask;
        this.detailReady = true;
        this._builtDetailSig = sig;
        console.log(`TERRAIN: Detail splat initialized (${readyCount} layers, ${halfW}x${splatH})`);

        if (!fromInit && typeof requestUpdate === "function")
            requestUpdate();
        return true;
    }

    _extractFrustumPlanes(projMat, viewMat, outPlanes) {
        const m0  = projMat[0]*viewMat[0]  + projMat[4]*viewMat[1]  + projMat[8]*viewMat[2]   + projMat[12]*viewMat[3];
        const m1  = projMat[1]*viewMat[0]  + projMat[5]*viewMat[1]  + projMat[9]*viewMat[2]   + projMat[13]*viewMat[3];
        const m2  = projMat[2]*viewMat[0]  + projMat[6]*viewMat[1]  + projMat[10]*viewMat[2]  + projMat[14]*viewMat[3];
        const m3  = projMat[3]*viewMat[0]  + projMat[7]*viewMat[1]  + projMat[11]*viewMat[2]  + projMat[15]*viewMat[3];

        const m4  = projMat[0]*viewMat[4]  + projMat[4]*viewMat[5]  + projMat[8]*viewMat[6]   + projMat[12]*viewMat[7];
        const m5  = projMat[1]*viewMat[4]  + projMat[5]*viewMat[5]  + projMat[9]*viewMat[6]   + projMat[13]*viewMat[7];
        const m6  = projMat[2]*viewMat[4]  + projMat[6]*viewMat[5]  + projMat[10]*viewMat[6]  + projMat[14]*viewMat[7];
        const m7  = projMat[3]*viewMat[4]  + projMat[7]*viewMat[5]  + projMat[11]*viewMat[6]  + projMat[15]*viewMat[7];

        const m8  = projMat[0]*viewMat[8]  + projMat[4]*viewMat[9]  + projMat[8]*viewMat[10]  + projMat[12]*viewMat[11];
        const m9  = projMat[1]*viewMat[8]  + projMat[5]*viewMat[9]  + projMat[9]*viewMat[10]  + projMat[13]*viewMat[11];
        const m10 = projMat[2]*viewMat[8]  + projMat[6]*viewMat[9]  + projMat[10]*viewMat[10] + projMat[14]*viewMat[11];
        const m11 = projMat[3]*viewMat[8]  + projMat[7]*viewMat[9]  + projMat[11]*viewMat[10] + projMat[15]*viewMat[11];

        const m12 = projMat[0]*viewMat[12] + projMat[4]*viewMat[13] + projMat[8]*viewMat[14]  + projMat[12]*viewMat[15];
        const m13 = projMat[1]*viewMat[12] + projMat[5]*viewMat[13] + projMat[9]*viewMat[14]  + projMat[13]*viewMat[15];
        const m14 = projMat[2]*viewMat[12] + projMat[6]*viewMat[13] + projMat[10]*viewMat[14] + projMat[14]*viewMat[15];
        const m15 = projMat[3]*viewMat[12] + projMat[7]*viewMat[13] + projMat[11]*viewMat[14] + projMat[15]*viewMat[15];

        outPlanes[0]  = m3 + m0; outPlanes[1]  = m7 + m4; outPlanes[2]  = m11 + m8;  outPlanes[3]  = m15 + m12;
        outPlanes[4]  = m3 - m0; outPlanes[5]  = m7 - m4; outPlanes[6]  = m11 - m8;  outPlanes[7]  = m15 - m12;
        outPlanes[8]  = m3 + m1; outPlanes[9]  = m7 + m5; outPlanes[10] = m11 + m9;  outPlanes[11] = m15 + m13;
        outPlanes[12] = m3 - m1; outPlanes[13] = m7 - m5; outPlanes[14] = m11 - m9;  outPlanes[15] = m15 - m13;
        outPlanes[16] = m3 + m2; outPlanes[17] = m7 + m6; outPlanes[18] = m11 + m10; outPlanes[19] = m15 + m14;
        outPlanes[20] = m3 - m2; outPlanes[21] = m7 - m6; outPlanes[22] = m11 - m10; outPlanes[23] = m15 - m14;

        for (let p = 0; p < 24; p += 4) {
            const invLen = 1.0 / (Math.hypot(outPlanes[p], outPlanes[p + 1], outPlanes[p + 2]) || 1.0);
            outPlanes[p] *= invLen; outPlanes[p + 1] *= invLen; outPlanes[p + 2] *= invLen; outPlanes[p + 3] *= invLen;
        }
    }

    _extractPlanesFromVP(vp, outPlanes) {
        outPlanes[0]  = vp[3] + vp[0]; outPlanes[1]  = vp[7] + vp[4]; outPlanes[2]  = vp[11] + vp[8];  outPlanes[3]  = vp[15] + vp[12];
        outPlanes[4]  = vp[3] - vp[0]; outPlanes[5]  = vp[7] - vp[4]; outPlanes[6]  = vp[11] - vp[8];  outPlanes[7]  = vp[15] - vp[12];
        outPlanes[8]  = vp[3] + vp[1]; outPlanes[9]  = vp[7] + vp[5]; outPlanes[10] = vp[11] + vp[9];  outPlanes[11] = vp[15] + vp[13];
        outPlanes[12] = vp[3] - vp[1]; outPlanes[13] = vp[7] - vp[5]; outPlanes[14] = vp[11] - vp[9];  outPlanes[15] = vp[15] - vp[13];
        outPlanes[16] = vp[3] + vp[2]; outPlanes[17] = vp[7] + vp[6]; outPlanes[18] = vp[11] + vp[10]; outPlanes[19] = vp[15] + vp[14];
        outPlanes[20] = vp[3] - vp[2]; outPlanes[21] = vp[7] - vp[6]; outPlanes[22] = vp[11] - vp[10]; outPlanes[23] = vp[15] - vp[14];

        for (let p = 0; p < 24; p += 4) {
            const invLen = 1.0 / (Math.hypot(outPlanes[p], outPlanes[p + 1], outPlanes[p + 2]) || 1.0);
            outPlanes[p] *= invLen; outPlanes[p + 1] *= invLen; outPlanes[p + 2] *= invLen; outPlanes[p + 3] *= invLen;
        }
    }

    _isSegmentVisible(seg, planes, fogActive, fox, foy, foz, fogDistSq) {
        if (planes) {
            for (let p = 0; p < 24; p += 4) {
                const a = planes[p], b = planes[p + 1], cc = planes[p + 2], d = planes[p + 3];
                const px = (a >= 0.0) ? seg.maxX : seg.minX;
                const py = (b >= 0.0) ? seg.maxY : seg.minY;
                const pz = (cc >= 0.0) ? seg.maxZ : seg.minZ;
                if (a * px + b * py + cc * pz + d < 0.0) return false;
            }
        }
        if (fogActive) {
            const fdx = Math.max(0.0, Math.max(seg.minX - fox, fox - seg.maxX));
            const fdy = Math.max(0.0, Math.max(seg.minY - foy, foy - seg.maxY));
            const fdz = Math.max(0.0, Math.max(seg.minZ - foz, foz - seg.maxZ));
            if (fdx * fdx + fdy * fdy + fdz * fdz > fogDistSq) return false;
        }
        return true;
    }

    draw() {
        const gl = renderer3d.gl;
        const projMat = renderer3d.getCurrentProjectionMatrix();
        const viewMat = renderer3d.getCurrentViewMatrix();
        gl.useProgram(this.terrainProgram);
        gl.uniformMatrix4fv(this.gpu_projectionMatrix, false, projMat);
        gl.uniformMatrix4fv(this.gpu_viewMatrix, false, viewMat);

        // Texture
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.mapTexture);
        gl.uniform1i(this.gpu_uSampler, 0);

        const useDod = this.usingRealTerrain
            && this.dodTexture != null
            && this.hasDodPolygons
            && typeof options_DrawDOD !== "undefined"
            && options_DrawDOD;
        if (this.dodTexture) {
            gl.activeTexture(gl.TEXTURE1);
            gl.bindTexture(gl.TEXTURE_2D, this.dodTexture);
            gl.uniform1i(this.gpu_uDodSampler, 1);
        }
        gl.uniform1i(this.gpu_uUseDodOverlay, useDod ? 1 : 0);

        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.splatArrayTexture);
        gl.uniform1i(this.gpu_uSplatArray, 2);

        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.detailArrayTexture);
        gl.uniform1i(this.gpu_uDetailArray, 3);

        const useShadows = !!(renderer3d.shadowsActiveThisFrame && renderer3d.shadowDepthTex);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, useShadows ? renderer3d.shadowDepthTex : (renderer3d.shadowDummyTex || null));
        if (this.gpu_uShadowMap !== null) gl.uniform1i(this.gpu_uShadowMap, 4);
        if (this.gpu_uUseShadows !== null) gl.uniform1i(this.gpu_uUseShadows, useShadows ? 1 : 0);
        if (useShadows && this.gpu_uLightSpaceMatrix !== null) {
            gl.uniformMatrix4fv(this.gpu_uLightSpaceMatrix, false, renderer3d.lightViewProjMatrix);
        }

        const rtsFogBind = (typeof window !== "undefined" && window.rtsFog && typeof window.rtsFog.getWorldFogBinding === "function")
            ? window.rtsFog.getWorldFogBinding(gl)
            : null;
        if (this.gpu_uRtsFogTex !== null) gl.uniform1i(this.gpu_uRtsFogTex, 6);
        if (rtsFogBind && rtsFogBind.tex) {
            gl.activeTexture(gl.TEXTURE6);
            gl.bindTexture(gl.TEXTURE_2D, rtsFogBind.tex);
            if (this.gpu_uRtsFogActive !== null) gl.uniform1i(this.gpu_uRtsFogActive, 1);
            if (this.gpu_uRtsFogHalfMap !== null) gl.uniform1f(this.gpu_uRtsFogHalfMap, rtsFogBind.halfMap);
            if (this.gpu_uRtsFogWhite !== null) gl.uniform1i(this.gpu_uRtsFogWhite, rtsFogBind.isWhite);
        } else if (this.gpu_uRtsFogActive !== null) {
            gl.uniform1i(this.gpu_uRtsFogActive, 0);
        }

        gl.activeTexture(gl.TEXTURE0);

        const useDetail = this.usingRealTerrain
            && this.detailReady
            && (typeof options_TerrainDetail === "undefined" || options_TerrainDetail);
        const usePrRefl = (typeof options_3dPrReflections !== "undefined" && !!options_3dPrReflections) ? 1 : 0;
        const cam = renderer3d.cameraPos;
        gl.uniform3f(this.gpu_uCameraPos, cam[0], cam[1], cam[2]);
        gl.uniform1i(this.gpu_uUseDetail, useDetail ? 1 : 0);
        if (this.gpu_uUsePrReflections !== null) gl.uniform1i(this.gpu_uUsePrReflections, usePrRefl);
        if (this.gpu_uSunDir !== null) {
            const sunDir = (typeof renderer3d.getMapSunDirection === "function") ? renderer3d.getMapSunDirection() : [0.4508, 0.8515, -0.3005];
            gl.uniform3f(this.gpu_uSunDir, sunDir[0], sunDir[1], sunDir[2]);
        }
        if (useDetail) {
            gl.uniform1fv(this.gpu_uLayerRepeats, this.detailLayerRepeats);
            gl.uniform1i(this.gpu_uActiveMask, this.detailActiveMask);
        }

        if (!this._frustumPlanes) this._frustumPlanes = new Float32Array(24);
        this._extractFrustumPlanes(projMat, viewMat, this._frustumPlanes);
        const fogActive = !!renderer3d.fogCullActive;
        const fo = renderer3d.fogCullOrigin || cam;
        const fogD = fogActive ? (renderer3d.fogCullDist || 0) : 0;
        const fogDistSq = fogD * fogD;
        const projScale = Math.max(1.0, projMat[5] || 1.0);
        const lod1DistSq = (240.0 * projScale) * (240.0 * projScale);
        const lod2DistSq = (520.0 * projScale) * (520.0 * projScale);
        const lod3DistSq = (950.0 * projScale) * (950.0 * projScale);

        if (!this._visSegList) this._visSegList = [];
        const visList = this._visSegList;
        visList.length = 0;
        for (let r = 0; r < this.segments.length; r++) {
            const row = this.segments[r];
            for (let c = 0; c < row.length; c++) {
                const segment = row[c];
                if (!this._isSegmentVisible(segment, this._frustumPlanes, fogActive, fo[0], fo[1], fo[2], fogDistSq)) {
                    continue;
                }
                const dx = Math.max(0.0, Math.max(segment.minX - cam[0], cam[0] - segment.maxX));
                const dy = Math.max(0.0, Math.max(segment.minY - cam[1], cam[1] - segment.maxY));
                const dz = Math.max(0.0, Math.max(segment.minZ - cam[2], cam[2] - segment.maxZ));
                const dSq = dx * dx + dy * dy + dz * dz;
                segment._sortDistSq = dSq;
                segment._sortLod = (dSq > lod3DistSq) ? 3 : ((dSq > lod2DistSq) ? 2 : ((dSq > lod1DistSq) ? 1 : 0));
                visList.push(segment);
            }
        }
        if (visList.length > 1) {
            visList.sort((a, b) => a._sortDistSq - b._sortDistSq);
        }
        for (let i = 0; i < visList.length; i++) {
            const seg = visList[i];
            seg.draw(seg._sortLod);
        }
        gl.bindVertexArray(null);
        this.lastDrawnSegments = visList.length;
    }

    drawDepth(aPosLoc, eyeViewProj = null, eyeX = 0, eyeY = 0, eyeZ = 0, maxDist = 0) {
        if (!this.segments) return;
        let planes = null;
        if (eyeViewProj) {
            if (!this._depthFrustumPlanes) this._depthFrustumPlanes = new Float32Array(24);
            this._extractPlanesFromVP(eyeViewProj, this._depthFrustumPlanes);
            planes = this._depthFrustumPlanes;
        }
        const useRange = maxDist > 0;
        const maxDistSq = (maxDist + 24.0) * (maxDist + 24.0);
        const lod1Sq = 220.0 * 220.0;
        const lod2Sq = 650.0 * 650.0;

        for (let r = 0; r < this.segments.length; r++) {
            const row = this.segments[r];
            for (let c = 0; c < row.length; c++) {
                const segment = row[c];
                if ((planes || useRange) && !this._isSegmentVisible(segment, planes, useRange, eyeX, eyeY, eyeZ, maxDistSq)) {
                    continue;
                }
                let lod = 0;
                if (useRange) {
                    const dx = Math.max(0.0, Math.max(segment.minX - eyeX, eyeX - segment.maxX));
                    const dz = Math.max(0.0, Math.max(segment.minZ - eyeZ, eyeZ - segment.maxZ));
                    const dSq = dx * dx + dz * dz;
                    if (dSq > lod2Sq) lod = 2;
                    else if (dSq > lod1Sq) lod = 1;
                }
                segment.drawDepth(aPosLoc, lod);
            }
        }
    }
}

class TerrainSegment {  
    gpu_vertexBuffer = [];
    vaos = [];

    constructor(xstart, zstart, span, lodScale = 1.0, size = 129) {
        const gl = renderer3d.gl;
        if (!gl) return;

        const totalFloats = size * size * 5; // 5 floats: x, y, z, u, v
        const vertexData = new Float32Array(totalFloats);

        const hSize = heightmap.size;
        const scaleX = heightmap.scalex;
        const scaleZ = heightmap.scalez;
        const halfTerrain = heightmap.terrainSize / 2;

        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

        let ptr = 0;
        for (let row = 0; row < size; row++) {
            const i = Math.min(hSize, Math.round(xstart + row * lodScale));
            const u = i / hSize;
            const worldX = (i * scaleX) - halfTerrain;

            for (let col = 0; col < size; col++) {
                const j = Math.min(hSize, Math.round(zstart + col * lodScale));
                const v = j / hSize;
                const worldZ = (j * scaleZ) - halfTerrain;
                const safeRow = Math.max(0, Math.min(hSize - 1, (hSize - 1) - j));
                const safeCol = Math.max(0, Math.min(hSize - 1, i));
                const worldY = heightmap.getHeightFromOffset(safeRow, safeCol);

                if (worldX < minX) minX = worldX; if (worldX > maxX) maxX = worldX;
                if (worldY < minY) minY = worldY; if (worldY > maxY) maxY = worldY;
                if (worldZ < minZ) minZ = worldZ; if (worldZ > maxZ) maxZ = worldZ;

                vertexData[ptr++] = worldX;
                vertexData[ptr++] = worldY;
                vertexData[ptr++] = worldZ;
                vertexData[ptr++] = u;
                vertexData[ptr++] = v;
            }
        }

        this.minX = minX;
        this.maxX = maxX;
        this.minY = minY - 1.0;
        this.maxY = maxY + 1.0;
        this.minZ = minZ;
        this.maxZ = maxZ;

        const gpuvertices = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, gpuvertices);
        gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.STATIC_DRAW);
        this.gpu_vertexBuffer.push(gpuvertices);

        // Pre-build 1 VAO per LOD sharing the same VBO + strided index buffer
        if (terrainRenderer && terrainRenderer.indices && terrainRenderer.gpu_verticesCoords >= 0) {
            const stride = HEIGHTMAP_STRIDE_SIZE;
            for (let lod = 0; lod < terrainRenderer.indices.length; lod++) {
                const vao = gl.createVertexArray();
                gl.bindVertexArray(vao);
                gl.bindBuffer(gl.ARRAY_BUFFER, gpuvertices);
                gl.enableVertexAttribArray(terrainRenderer.gpu_verticesCoords);
                gl.vertexAttribPointer(terrainRenderer.gpu_verticesCoords, 3, gl.FLOAT, false, stride, 0);
                if (terrainRenderer.gpu_textureCoords >= 0) {
                    gl.enableVertexAttribArray(terrainRenderer.gpu_textureCoords);
                    gl.vertexAttribPointer(terrainRenderer.gpu_textureCoords, 2, gl.FLOAT, false, stride, 12);
                }
                gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, terrainRenderer.indices[lod]);
                gl.bindVertexArray(null);
                this.vaos.push(vao);
            }
        }
    }

    draw(lod) {
        const gl = renderer3d.gl;
        const safeLod = Math.min(lod || 0, terrainRenderer.indices.length - 1);
        const vao = this.vaos[safeLod];
        if (vao) {
            gl.bindVertexArray(vao);
            gl.drawElements(gl.TRIANGLE_STRIP, terrainRenderer.TERRAINSEGMENT_LODINDEXSIZE[safeLod], gl.UNSIGNED_SHORT, 0);
            return;
        }
        const vertexbuffer = this.gpu_vertexBuffer[0];
        if (!vertexbuffer) return;

        gl.bindBuffer(gl.ARRAY_BUFFER, vertexbuffer);
        const stride = HEIGHTMAP_STRIDE_SIZE;
        gl.vertexAttribPointer(terrainRenderer.gpu_verticesCoords, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(terrainRenderer.gpu_verticesCoords);
        gl.vertexAttribPointer(terrainRenderer.gpu_textureCoords, 2, gl.FLOAT, false, stride, 12);
        gl.enableVertexAttribArray(terrainRenderer.gpu_textureCoords);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, terrainRenderer.indices[safeLod]);
        gl.drawElements(gl.TRIANGLE_STRIP, terrainRenderer.TERRAINSEGMENT_LODINDEXSIZE[safeLod], gl.UNSIGNED_SHORT, 0);
    }

    drawDepth(aPosLoc, lod) {
        const gl = renderer3d.gl;
        const vertexbuffer = this.gpu_vertexBuffer[0];
        if (!vertexbuffer) return;
        const safeLod = Math.min(lod || 0, terrainRenderer.indices.length - 1);

        gl.bindBuffer(gl.ARRAY_BUFFER, vertexbuffer);
        const stride = HEIGHTMAP_STRIDE_SIZE; // 20 bytes: pos at offset 0
        gl.vertexAttribPointer(aPosLoc, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(aPosLoc);

        const indicesForLod = terrainRenderer.indices[safeLod];
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indicesForLod);

        gl.drawElements(gl.TRIANGLE_STRIP, terrainRenderer.TERRAINSEGMENT_LODINDEXSIZE[safeLod], gl.UNSIGNED_SHORT, 0);
    }
}

$(() => {
    terrainRenderer = new TerrainRenderer();
});