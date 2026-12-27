/**
 * The Mars Exploration Rover lander in meters, before it is drawn bigger with the rover.
 *
 * Sources:
 * [1] JPL, "Mars Exploration Rover Landings" press kit, January 2004
 *     https://www.jpl.nasa.gov/news/press_kits/merlandings.pdf
 * [2] JPL, "Healthy Rover Shows Its New Neighborhood on Mars", January 4, 2004
 *     https://www.jpl.nasa.gov/news/healthy-rover-shows-its-new-neighborhood-on-mars/
 * [3] NASA, "How We Land on Mars"
 *     https://science.nasa.gov/planetary-science/programs/mars-exploration/how-we-land-on-mars
 * [4] JPL, "How to Land Softly on a Hard Planet"
 *     https://www.jpl.nasa.gov/news/how-to-land-softly-on-a-hard-planet
 */

/** The front of Spirit's deck was on average about 37 cm off the ground [2]. */
export const DECK_HEIGHT = 0.37;

/** The parachute opens to about 15 m in diameter [1]. */
export const PARACHUTE_DIAMETER = 15;

/** The bridle is cut 10 to 15 m above the ground [1]. */
export const RELEASE_ALTITUDE = 15;

/**
 * Approximation: this is the size [3] gives for the bags of Mars Pathfinder, whose landing system
 * the rovers inherited. No figure of their own was found.
 */
export const AIRBAG_CLUSTER_DIAMETER = 5;

/** One bag of six lobes on each of the four faces [1][4]. */
export const LOBES_PER_FACE = 6;

/** The cruise vehicle, which holds the folded lander, is 2.65 m in diameter [1]. */
const AEROSHELL_DIAMETER = 2.65;

/**
 * Approximation: the biggest triangle that fits in the aeroshell. No published petal size was found.
 */
export const PETAL_EDGE = (AEROSHELL_DIAMETER / 2) * Math.sqrt(3);

/** Approximation, from photos: the corners of the petals are cut off, this far along each edge. */
export const PETAL_CORNER_CUT = 0.5;

/** From the middle of a petal to the middle of its edges. */
export const PETAL_INRADIUS = PETAL_EDGE / (2 * Math.sqrt(3));

/**
 * Approximation: how far from its middle the open lander reaches the ground, along the petals and
 * the fabric between them. The second move of the shipped program passes 1.92 m from the middle
 * at this scale, and by then the rover has to be on the ground.
 */
export const FOOTPRINT_RADIUS = 1.9;
