import type { ImageMetadata } from "astro";
import photo01 from "../fixtures/glass-photos/photo-01.webp";
import photo02 from "../fixtures/glass-photos/photo-02.webp";
import photo03 from "../fixtures/glass-photos/photo-03.webp";
import photo04 from "../fixtures/glass-photos/photo-04.webp";
import photo05 from "../fixtures/glass-photos/photo-05.webp";
import photo06 from "../fixtures/glass-photos/photo-06.webp";
import photo07 from "../fixtures/glass-photos/photo-07.webp";
import photo08 from "../fixtures/glass-photos/photo-08.webp";
import photo09 from "../fixtures/glass-photos/photo-09.webp";
import { GLASS_PROFILE_URL, type GlassPhoto } from "./glass";

export interface FixtureGlassPhoto extends GlassPhoto {
  imageAsset: ImageMetadata;
}

const FIXTURE_PHOTOS: readonly FixtureGlassPhoto[] = [
  {
    id: "fixture-01",
    description: "Evening light along Elliott Bay",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-01`,
    width: photo01.width,
    height: photo01.height,
    prominentColor: "#c2783a",
    imageUrl: "https://cdn.glass.photo/fixture-01/2048",
    imageAsset: photo01,
    isPinned: true,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 23mm F1.4 DC DN | Contemporary",
      focalLength: "23mm (35mm)",
      aperture: "ƒ/2.0",
      exposureTime: "1/500s",
      iso: "160",
      dateTaken: "2026-10-18T01:30:00Z",
    },
  },
  {
    id: "fixture-02",
    description: "Cedar canopy in the Cascades",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-02`,
    width: photo02.width,
    height: photo02.height,
    prominentColor: "#2d4a3e",
    imageUrl: "https://cdn.glass.photo/fixture-02/2048",
    imageAsset: photo02,
    isPinned: true,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 56mm F1.4 DC DN | Contemporary",
      focalLength: "56mm (85mm)",
      aperture: "ƒ/1.8",
      exposureTime: "1/320s",
      iso: "200",
      dateTaken: "2026-09-12T18:15:00Z",
    },
  },
  {
    id: "fixture-03",
    description: "Rain reflections in Capitol Hill",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-03`,
    width: photo03.width,
    height: photo03.height,
    prominentColor: "#344966",
    imageUrl: "https://cdn.glass.photo/fixture-03/2048",
    imageAsset: photo03,
    isPinned: true,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 23mm F1.4 DC DN | Contemporary",
      focalLength: "23mm (35mm)",
      aperture: "ƒ/1.4",
      exposureTime: "1/125s",
      iso: "800",
      dateTaken: "2026-11-04T03:45:00Z",
    },
  },
  {
    id: "fixture-04",
    description: "Afternoon shadows on brick facade",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-04`,
    width: photo04.width,
    height: photo04.height,
    prominentColor: "#9e5a40",
    imageUrl: "https://cdn.glass.photo/fixture-04/2048",
    imageAsset: photo04,
    isPinned: false,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Fujifilm XF18-55mmF2.8-4 R LM OIS",
      focalLength: "35mm (52mm)",
      aperture: "ƒ/4.0",
      exposureTime: "1/400s",
      iso: "160",
      dateTaken: "2026-12-01T22:10:00Z",
    },
  },
  {
    id: "fixture-05",
    description: "Ferry crossing Puget Sound",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-05`,
    width: photo05.width,
    height: photo05.height,
    prominentColor: "#3a6369",
    imageUrl: "https://cdn.glass.photo/fixture-05/2048",
    imageAsset: photo05,
    isPinned: false,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 56mm F1.4 DC DN | Contemporary",
      focalLength: "56mm (85mm)",
      aperture: "ƒ/2.8",
      exposureTime: "1/1000s",
      iso: "160",
      dateTaken: "2026-11-22T20:00:00Z",
    },
  },
  {
    id: "fixture-06",
    description: "Espresso bar window study",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-06`,
    width: photo06.width,
    height: photo06.height,
    prominentColor: "#7c5c38",
    imageUrl: "https://cdn.glass.photo/fixture-06/2048",
    imageAsset: photo06,
    isPinned: false,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 23mm F1.4 DC DN | Contemporary",
      focalLength: "23mm (35mm)",
      aperture: "ƒ/2.0",
      exposureTime: "1/200s",
      iso: "400",
      dateTaken: "2026-11-15T17:20:00Z",
    },
  },
  {
    id: "fixture-07",
    description: "Ridgeline after first snow",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-07`,
    width: photo07.width,
    height: photo07.height,
    prominentColor: "#4a4468",
    imageUrl: "https://cdn.glass.photo/fixture-07/2048",
    imageAsset: photo07,
    isPinned: false,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Fujifilm XF18-55mmF2.8-4 R LM OIS",
      focalLength: "18mm (27mm)",
      aperture: "ƒ/5.6",
      exposureTime: "1/800s",
      iso: "160",
      dateTaken: "2026-11-08T19:45:00Z",
    },
  },
  {
    id: "fixture-08",
    description: "Mossy trail near Snoqualmie",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-08`,
    width: photo08.width,
    height: photo08.height,
    prominentColor: "#546a50",
    imageUrl: "https://cdn.glass.photo/fixture-08/2048",
    imageAsset: photo08,
    isPinned: false,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 56mm F1.4 DC DN | Contemporary",
      focalLength: "56mm (85mm)",
      aperture: "ƒ/2.0",
      exposureTime: "1/250s",
      iso: "320",
      dateTaken: "2026-10-29T18:50:00Z",
    },
  },
  {
    id: "fixture-09",
    description: "Last light over Ballard locks",
    shareUrl: `${GLASS_PROFILE_URL}/fixture-09`,
    width: photo09.width,
    height: photo09.height,
    prominentColor: "#6e3f35",
    imageUrl: "https://cdn.glass.photo/fixture-09/2048",
    imageAsset: photo09,
    isPinned: false,
    exif: {
      camera: "Fujifilm X-S20",
      lens: "Sigma 23mm F1.4 DC DN | Contemporary",
      focalLength: "23mm (35mm)",
      aperture: "ƒ/2.2",
      exposureTime: "1/640s",
      iso: "200",
      dateTaken: "2026-10-10T01:10:00Z",
    },
  },
];

export function getFixtureGlassPhotos(): readonly FixtureGlassPhoto[] {
  return FIXTURE_PHOTOS;
}
