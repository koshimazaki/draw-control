/**
 * The pod figure: the flyer with its wings and tail fin taken off, for a guide that tests
 * whether a video model copies the flyer's wings. Same body, same white nose, same place,
 * nothing sticking out sideways or up.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { applyMotionCommand, beatPathBase } from "@motion-studio/core/internal";
import { createGlider, type FigureShape } from "../src/characters/glider";

function parts(shape: FigureShape) {
  const g = createGlider();
  g.setShape(shape);
  g.object.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  g.object.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const box = new THREE.Box3().setFromObject(g.object);
  return { meshes, box, size: box.getSize(new THREE.Vector3()) };
}
const positions = (m: THREE.Mesh) => Array.from(m.geometry.getAttribute("position").array);

describe("the pod figure", () => {
  it("is the flyer's body and white nose, and nothing else", () => {
    const pod = parts("pod"), flyer = parts("flyer");
    expect(flyer.meshes).toHaveLength(5);   // body, two wings, fin, nose
    expect(pod.meshes).toHaveLength(2);
    const [body, nose] = pod.meshes;
    expect(positions(body)).toEqual(positions(flyer.meshes[0]));
    expect(body.position.toArray()).toEqual(flyer.meshes[0].position.toArray());
    expect(positions(nose)).toEqual(positions(flyer.meshes[4]));
    expect(nose.position.toArray()).toEqual([0, 1.2, 1.7]);
    expect((nose.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
  });

  it("has no wingspan or fin: no wider or taller than the body", () => {
    const pod = parts("pod"), flyer = parts("flyer");
    expect(flyer.size.x).toBeGreaterThan(3.7);
    expect(pod.size.x).toBeLessThan(1.25);
    expect(pod.box.max.y).toBeLessThan(flyer.box.max.y - 0.4);
    expect(pod.box.max.z).toBeCloseTo(flyer.box.max.z, 5);   // the same nose, as far forward
  });

  it("is offered by the setFigure command and the script's figure line", () => {
    const base = beatPathBase({ seconds: 8, bpm: 120, offsetSeconds: 0, audio: { name: "drums", licence: "MIT" } });
    expect(applyMotionCommand(base, { type: "setFigure", shape: "pod" }).figure?.shape).toBe("pod");
    expect(applyMotionCommand(base, { type: "applyScript", script: "figure: shape pod body #ff6a13 head #ffb27a\nbeats 0-8 | action: rest\n" }).figure).toEqual({ shape: "pod", body: "#ff6a13", head: "#ffb27a" });
    expect(() => applyMotionCommand(base, { type: "setFigure", shape: "plane" })).toThrow(/pod/);
  });
});
