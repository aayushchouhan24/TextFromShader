// Shared with Text From Shader (src/touch). Turns the touch field into a per-particle offset in world units.
// fuv: where this particle sits on the field (0..1); plane: world size the field covers; random: per-particle randoms.
uniform sampler2D uField;  // rg = offset (field uv units), ba = velocity
uniform sampler2D uFieldZ; // r = depth offset (field height units)
uniform float uSilk;       // 1 = silk: the picture moves as one sheet
uniform float uGrain;      // 1 = sand: each grain reads a nearby spot, so neighbours don't move as one
uniform float uScatter;    // old (bouncy): how far grains spray sideways and lift

vec3 touchOffset(vec2 fuv, vec2 plane, vec3 random) {
    float r1 = fract(random.x * 7.13), r2 = fract(random.y * 3.71) - .5, r3 = fract(random.z * 5.29);
    fuv += vec2(r2, r1 - .5) * uGrain * .012;
    vec2 off = texture2D(uField, fuv).rg;
    float m = length(off);
    vec2 dir = off / (m + 1e-5), side = vec2(-dir.y, dir.x);
    float hit = m * plane.y;
    vec3 grains = vec3(dir * hit * (.25 + 1.5 * r1) + side * hit * r2 * 2.2 * uScatter, hit * (.4 + 3. * r3) * uScatter);
    vec3 sheet = vec3(off * plane, hit * 1.2);
    vec3 o = mix(grains, sheet, uSilk);
    o.z += texture2D(uFieldZ, fuv).r * plane.y * mix(.5 + 1.5 * r3, 1., uSilk);
    return o;
}
