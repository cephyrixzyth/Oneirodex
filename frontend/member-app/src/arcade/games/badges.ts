/** What the game room keeps score of, in the order of the score board. */
export const SCORED: { id: string; name: string; unit: string }[] = [
  { id: 'bowling', name: 'Bowling', unit: 'points' },
  { id: 'skee', name: 'Skeeball', unit: 'points' },
  { id: 'hoops', name: 'Basketball', unit: 'points' },
  { id: 'darts', name: 'Darts', unit: 'points' },
  { id: 'hockey', name: 'Air hockey', unit: 'goals ahead' },
  { id: 'moles', name: 'Whack a mole', unit: 'points' },
  { id: 'punch', name: 'Punching machine', unit: 'points' },
  { id: 'gallery', name: 'Sharp Shot', unit: 'points' },
  { id: 'night', name: 'Night Shift', unit: 'points' },
]

/** The achievements of the arcade: what they are called, and what they ask for. */
export const BADGES: { id: string; name: string; how: string }[] = [
  { id: 'strike', name: 'Clean sweep', how: 'All ten pins with one ball' },
  { id: 'turkey', name: 'Turkey', how: 'Three strikes in a row' },
  { id: 'lane-king', name: 'King of the lane', how: '150 points in a game of bowling' },
  { id: 'high-roller', name: 'High roller', how: '300 points in skeeball' },
  { id: 'hot-hand', name: 'Hot hand', how: '30 points in basketball' },
  { id: 'bullseye', name: 'Bullseye', how: 'The middle of the dartboard' },
  { id: 'ton-eighty', name: 'One hundred and eighty', how: 'Three treble twenties in one round' },
  { id: 'ice-cool', name: 'Ice cool', how: 'Beat the robot at air hockey' },
  { id: 'shut-out', name: 'Not one', how: 'Beat the robot without a goal against you' },
  { id: 'mole-boss', name: 'Head gardener', how: '350 points in whack a mole' },
  { id: 'iron-fist', name: 'Iron fist', how: 'A punch of 900 or more' },
  { id: 'sharp-eye', name: 'Sharp eye', how: 'Reach the fourth round of Sharp Shot' },
  { id: 'night-owl', name: 'Night owl', how: 'Reach the fifth night of Night Shift' },
  { id: 'two-guns', name: 'Two guns', how: 'Play a shooter with a second gun' },
  { id: 'all-rounder', name: 'All-rounder', how: 'Play everything in the game room once' },
  { id: 'regular', name: 'Regular', how: 'Play fifty rounds in the game room' },
]
export const badgeName = (id: string) => BADGES.find((badge) => badge.id === id)?.name || id
