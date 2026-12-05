import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeMeshInviteCode,
  DEFAULT_MESH_RELAY_URL,
  encodeMeshInviteCode,
  generateDefaultMeshCredentials,
  HOST_MESH_SERVICE_IP
} from "./mesh-code.mjs";

test("encodes and decodes a valid v1 mesh invite code", () => {
  const creds = generateDefaultMeshCredentials();
  assert.match(creds.networkName, /^soqaro-[0-9a-f]{8}$/);
  assert.ok(creds.networkSecret.length >= 16);

  const code = encodeMeshInviteCode({
    networkName: creds.networkName,
    networkSecret: creds.networkSecret,
    hostPort: 3000
  });
  assert.ok(code.startsWith("soqaro-mesh://v1/"));

  const decoded = decodeMeshInviteCode(code);
  assert.deepEqual(decoded, {
    networkName: creds.networkName,
    networkSecret: creds.networkSecret,
    hostPort: 3000,
    relayUrl: DEFAULT_MESH_RELAY_URL,
    hostIp: HOST_MESH_SERVICE_IP
  });
});

test("preserves custom relay and port", () => {
  const code = encodeMeshInviteCode({
    networkName: "soqaro-test1234",
    networkSecret: "super-secret-key",
    hostPort: 4567,
    relayUrl: "tcp://relay.example.com:11010",
    hostIp: "10.144.144.9"
  });
  const decoded = decodeMeshInviteCode(`  ${code}  `);
  assert.equal(decoded.hostPort, 4567);
  assert.equal(decoded.relayUrl, "tcp://relay.example.com:11010");
  assert.equal(decoded.hostIp, "10.144.144.9");
});

test("rejects malformed invite codes", () => {
  assert.throws(() => decodeMeshInviteCode("http://127.0.0.1:3000"), /无效的联机码/);
  assert.throws(() => decodeMeshInviteCode("soqaro-mesh://v1/!!!"), /解码失败/);
});
