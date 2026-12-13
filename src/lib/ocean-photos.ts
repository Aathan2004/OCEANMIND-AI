/**
 * Ocean photography used across AquaIntel.
 * All photos are free to use under the Unsplash License (https://unsplash.com/license),
 * checked on each photo page in December 2026. They are served from Unsplash's
 * image CDN (as Unsplash's guidelines ask), resized and re-encoded per screen.
 */
export type PhotoKey =
  | "abyss"
  | "photic"
  | "lagoon"
  | "rays"
  | "foam"
  | "shoal"
  | "jelly"
  | "bubbles"
  | "swell"
  | "whaleShark"
  | "vessel"
  | "ripples"
  | "turtle"
  | "reef"
  | "seafloor"
  | "shallows";

export interface OceanPhoto {
  id: string;
  page: string;
  alt: string;
  /** CSS object-position for the subject */
  focus?: string;
}

const U = "https://unsplash.com/photos/";

export const PHOTOS: Record<PhotoKey, OceanPhoto> = {
  abyss: { id: "photo-1530053969600-caed2596d242", page: `${U}clear-blue-body-of-water-XexawgzYOBc`, alt: "Light falling into deep blue open water", focus: "50% 30%" },
  photic: { id: "photo-1760039894970-eb66a3633c5a", page: `${U}underwater-view-with-sunlight-filtering-through-water-ZwcCisqoAv4`, alt: "Sunlight filtering down through the water column" },
  lagoon: { id: "photo-1507295386538-ddd5e86cd597", page: `${U}boat-on-body-of-water-qE1Y8GQKhEk`, alt: "Aerial view of a boat on clear turquoise water" },
  rays: { id: "photo-1738102442971-f0263a36ea7d", page: `${U}the-sun-shines-through-the-water-in-the-ocean-dOZakR-Sdfw`, alt: "Sun rays reaching a rocky seabed" },
  foam: { id: "photo-1565733293285-77aa342b22dd", page: `${U}ocean-water-with-white-sea-foam-hYAkdFZb-Yg`, alt: "Aerial view of dark ocean water with white sea foam" },
  shoal: { id: "photo-1544551763-77ef2d0cfc6c", page: `${U}silver-fishes-underwater-YV593oyMKmo`, alt: "A school of silver fish swimming together", focus: "50% 45%" },
  jelly: { id: "photo-1508138119323-5452bd81d53d", page: `${U}jelly-fish-under-the-sea-tBnLsg_VDJw`, alt: "Jellyfish drifting in dark water" },
  bubbles: { id: "photo-1567628065080-ecdec09a7588", page: `${U}a-group-of-fish-swimming-in-the-water-6-wZzd2hCOs`, alt: "Sunlight and bubbles in deep blue water" },
  swell: { id: "photo-1514747975201-4715db583da9", page: `${U}turbulent-blue-ocean-wave-with-foam-8tyCOqTqdqg`, alt: "A turbulent ocean wave breaking with foam" },
  whaleShark: { id: "photo-1782919832212-69794e1b4ec8", page: `${U}a-whale-shark-swims-gracefully-in-clear-blue-ocean-water-qJiaYbrxcy4`, alt: "A whale shark swimming in open blue water" },
  vessel: { id: "photo-1592701649316-3d3afe31a6b1", page: `${U}red-and-white-ship-on-sea-during-daytime-hnrdJ3ICJb0`, alt: "Aerial view of a red and white ship at sea" },
  ripples: { id: "photo-1786955498099-1eca17bf4728", page: `${U}blue-ocean-water-with-ripples-OWjRsCNp9Ws`, alt: "Ripples across blue ocean water" },
  turtle: { id: "photo-1709483095301-2d1f3e95b1d4", page: `${U}a-sea-turtle-swimming-in-the-ocean-9R_bNdo4-2I`, alt: "A sea turtle swimming in sunlit water" },
  reef: { id: "photo-1583212292454-1fe6229603b7", page: `${U}school-of-fish-in-body-of-water-9y7y26C-l4Y`, alt: "Reef fish over a coral reef" },
  seafloor: { id: "photo-1604599340287-2042e85a3802", page: `${U}shimmering-sunlight-on-deep-ocean-floor-3o5oUjrD90w`, alt: "Shimmering light on a deep ocean floor" },
  shallows: { id: "photo-1470217407524-b1e77afc6ec5", page: `${U}an-aerial-view-of-a-body-of-water-eWSh-bkaKU8`, alt: "Aerial view of bright shallow water" },
};

const WIDTHS = [640, 1080, 1600, 2200];

export function photoUrl(key: PhotoKey, w: number, q = 70) {
  return `https://images.unsplash.com/${PHOTOS[key].id}?auto=format&fit=crop&w=${w}&q=${q}`;
}

export function photoSrcSet(key: PhotoKey, q = 70) {
  return WIDTHS.map((w) => `${photoUrl(key, w, q)} ${w}w`).join(", ");
}
