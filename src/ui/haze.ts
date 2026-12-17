/**
 * Haze measured from the building, not the camera. Zooming out never hides the model:
 * only the far edge of the ground fades into the sky. Import before any material is compiled.
 */
import * as THREE from 'three'

/** How far the ground and roads run from the building. */
export const GROUND = 20000

export const makeHaze = (color: number): THREE.Fog => new THREE.Fog(color, GROUND * 0.1, GROUND * 0.95)

const chunk = THREE.ShaderChunk
chunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogOffset;
#endif`
// The view matrix holds the world origin and the up direction, so no extra uniforms are needed.
chunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogOffset = mvPosition.xyz - viewMatrix[3].xyz;
  vFogOffset -= viewMatrix[1].xyz * dot(vFogOffset, viewMatrix[1].xyz);
#endif`
chunk.fog_pars_fragment = chunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying vec3 vFogOffset;')
chunk.fog_fragment = chunk.fog_fragment.replace('#ifdef USE_FOG', '#ifdef USE_FOG\n\tfloat vFogDepth = length( vFogOffset );')
