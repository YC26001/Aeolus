/**
 * MediaPipe Hand Landmarker 的 21 個手部節點索引。
 * @see https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
 */
export const HandLandmark = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_FINGER_MCP: 5,
  INDEX_FINGER_PIP: 6,
  INDEX_FINGER_DIP: 7,
  INDEX_FINGER_TIP: 8,
  MIDDLE_FINGER_MCP: 9,
  MIDDLE_FINGER_PIP: 10,
  MIDDLE_FINGER_DIP: 11,
  MIDDLE_FINGER_TIP: 12,
  RING_FINGER_MCP: 13,
  RING_FINGER_PIP: 14,
  RING_FINGER_DIP: 15,
  RING_FINGER_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

export const INDEX_FINGER_TIP = HandLandmark.INDEX_FINGER_TIP;
export const LANDMARK_COUNT = 21;

/** 手部骨架連線（節點索引配對）。 */
export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // 拇指
  [HandLandmark.WRIST, HandLandmark.THUMB_CMC],
  [HandLandmark.THUMB_CMC, HandLandmark.THUMB_MCP],
  [HandLandmark.THUMB_MCP, HandLandmark.THUMB_IP],
  [HandLandmark.THUMB_IP, HandLandmark.THUMB_TIP],
  // 食指
  [HandLandmark.WRIST, HandLandmark.INDEX_FINGER_MCP],
  [HandLandmark.INDEX_FINGER_MCP, HandLandmark.INDEX_FINGER_PIP],
  [HandLandmark.INDEX_FINGER_PIP, HandLandmark.INDEX_FINGER_DIP],
  [HandLandmark.INDEX_FINGER_DIP, HandLandmark.INDEX_FINGER_TIP],
  // 中指
  [HandLandmark.MIDDLE_FINGER_MCP, HandLandmark.MIDDLE_FINGER_PIP],
  [HandLandmark.MIDDLE_FINGER_PIP, HandLandmark.MIDDLE_FINGER_DIP],
  [HandLandmark.MIDDLE_FINGER_DIP, HandLandmark.MIDDLE_FINGER_TIP],
  // 無名指
  [HandLandmark.RING_FINGER_MCP, HandLandmark.RING_FINGER_PIP],
  [HandLandmark.RING_FINGER_PIP, HandLandmark.RING_FINGER_DIP],
  [HandLandmark.RING_FINGER_DIP, HandLandmark.RING_FINGER_TIP],
  // 小指
  [HandLandmark.WRIST, HandLandmark.PINKY_MCP],
  [HandLandmark.PINKY_MCP, HandLandmark.PINKY_PIP],
  [HandLandmark.PINKY_PIP, HandLandmark.PINKY_DIP],
  [HandLandmark.PINKY_DIP, HandLandmark.PINKY_TIP],
  // 掌心橫向
  [HandLandmark.INDEX_FINGER_MCP, HandLandmark.MIDDLE_FINGER_MCP],
  [HandLandmark.MIDDLE_FINGER_MCP, HandLandmark.RING_FINGER_MCP],
  [HandLandmark.RING_FINGER_MCP, HandLandmark.PINKY_MCP],
];
