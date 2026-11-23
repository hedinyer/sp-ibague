import assert from "node:assert/strict";
import { isMapsLinkHost, parseMapsLocation } from "./parse-maps-location.ts";

assert.deepEqual(
  parseMapsLocation("https://www.google.com/maps?q=7.119349,-73.122155"),
  { lat: 7.119349, lng: -73.122155 },
);

assert.deepEqual(
  parseMapsLocation(
    "https://www.google.com/maps/place/Foo/@7.119349,-73.122155,17z",
  ),
  { lat: 7.119349, lng: -73.122155 },
);

assert.deepEqual(
  parseMapsLocation(
    "https://www.google.com/maps/dir/?api=1&destination=7.12,-73.12",
  ),
  { lat: 7.12, lng: -73.12 },
);

assert.deepEqual(
  parseMapsLocation("https://maps.apple.com/?ll=7.1,-73.1"),
  { lat: 7.1, lng: -73.1 },
);

assert.deepEqual(parseMapsLocation("geo:7.119,-73.122"), {
  lat: 7.119,
  lng: -73.122,
});

assert.deepEqual(parseMapsLocation("7.119349, -73.122155"), {
  lat: 7.119349,
  lng: -73.122155,
});

assert.deepEqual(
  parseMapsLocation(
    "https://www.google.com/maps/place/X/data=!3d7.05!4d-73.85",
  ),
  { lat: 7.05, lng: -73.85 },
);

assert.equal(parseMapsLocation("https://maps.app.goo.gl/abc"), null);
assert.equal(parseMapsLocation("0,0"), null);
assert.equal(parseMapsLocation("bogotá centro"), null);
assert.equal(isMapsLinkHost("maps.app.goo.gl"), true);
assert.equal(isMapsLinkHost("evil.example"), false);

console.log("parse-maps-location.check OK");
