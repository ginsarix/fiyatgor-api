// the types a firm can choose from, named as react-native-vision-camera expects them
export const BARCODE_TYPES = [
  "ean-13",
  "upc-a",
  "ean-8",
  "upc-e",
  "code-128",
  "qr",
  "code-93",
] as const;

export type BarcodeType = (typeof BARCODE_TYPES)[number];

export const DEFAULT_BARCODE_TYPES: BarcodeType[] = [
  "ean-13",
  "upc-a",
  "ean-8",
  "upc-e",
  "code-128",
  "qr",
];
