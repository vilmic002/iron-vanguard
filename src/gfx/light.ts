/** Rough surfaces reflect the sky almost evenly, so they reuse the diffuse light instead of a costly second lookup. */
export function roughLight(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', `
    #ifdef USE_ENVMAP
      vec3 skyLight = getIBLIrradiance(geometryNormal);
      irradiance += skyLight;
      radiance += skyLight * RECIPROCAL_PI;
    #endif`);
}
