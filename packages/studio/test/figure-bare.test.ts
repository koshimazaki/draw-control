/**
 * The bare figure: the pod without its white nose, for a guide that tests whether a video
 * model copies the white front marker onto the subject. Same body as the pod, same place,
 * same orange, and nothing white anywhere on it.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyMotionCommand, beatPathBase } from "@motion-studio/core/internal";
import { createGlider, GLIDER_COLOURS, type FigureShape } from "../src/characters/glider";

function parts(shape: FigureShape) {
  const g = createGlider();
  g.setShape(shape);
  g.object.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  g.object.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const box = new THREE.Box3().setFromObject(g.object);
  return { meshes, box };
}
const positions = (m: THREE.Mesh) => Array.from(m.geometry.getAttribute("position").array);
const materials = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];

describe("the bare figure", () => {
  it("is the pod's body alone: no mesh uses the white front material", () => {
    // One figure: take the white front material off the pod, then switch the same figure to bare.
    const g = createGlider();
    g.setShape("pod");
    const podMeshes: THREE.Mesh[] = [];
    g.object.traverse(o => { if (o instanceof THREE.Mesh) podMeshes.push(o); });
    const front = materials(podMeshes[1])[0];
    expect(front.color.getHex()).toBe(GLIDER_COLOURS.front);
    g.setShape("bare");
    const meshes: THREE.Mesh[] = [];
    g.object.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    expect(meshes).toHaveLength(1);
    for (const mat of meshes.flatMap(materials)) {
      expect(mat).not.toBe(front);
      expect(mat.color.getHex()).not.toBe(0xffffff);
    }
  });

  it("otherwise matches the pod's body: geometry, position, colour, size", () => {
    const bare = parts("bare"), pod = parts("pod");
    const [body] = bare.meshes, podBody = pod.meshes[0];
    expect(positions(body)).toEqual(positions(podBody));
    expect(body.position.toArray()).toEqual(podBody.position.toArray());
    expect(materials(body)[0].color.getHex()).toBe(materials(podBody)[0].color.getHex());
    expect(materials(body)[0].color.getHex()).toBe(GLIDER_COLOURS.body);
    expect(bare.box.min.toArray()).toEqual(pod.box.min.toArray());
    expect(bare.box.max.x).toBeCloseTo(pod.box.max.x, 5);
    expect(bare.box.max.y).toBeCloseTo(pod.box.max.y, 5);
    expect(bare.box.max.z).toBeLessThanOrEqual(pod.box.max.z);   // the nose sphere reached a little further
  });

  it("is offered by setFigure and the script's figure line", () => {
    const base = beatPathBase({ seconds: 8, bpm: 120, offsetSeconds: 0, audio: { name: "drums", licence: "MIT" } });
    expect(applyMotionCommand(base, { type: "setFigure", shape: "bare" }).figure?.shape).toBe("bare");
    expect(applyMotionCommand(base, { type: "applyScript", script: "figure: shape bare body #ff6a13 head #ffb27a\nbeats 0-8 | action: rest\n" }).figure).toEqual({ shape: "bare", body: "#ff6a13", head: "#ffb27a" });
    expect(() => applyMotionCommand(base, { type: "setFigure", shape: "plane" })).toThrow(/bare/);
  });
});
