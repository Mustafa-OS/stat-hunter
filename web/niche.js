// Niche questions for the sport tiles: every press of a tile puts a new one in the box.
// Each is a two-group comparison the sport's database can answer.
export const NICHE = {
  football: [
    "Do 12:30 Premier League kick-offs have fewer goals than 3pm ones?",
    "Is 2-0 at half-time safer in the Bundesliga than in Serie A?",
    "Do Boxing Day matches have more goals than the rest of December?",
    "Do 0-0 half-times stay 0-0 more often in Serie A than elsewhere?",
    "Do heavy away favourites win less often than the odds say?",
    "Do Friday-night games get more yellow cards than Saturday 3pm ones?",
    "Do teams with zero corners win more often than teams with 10+?",
    "Do teams that just won 4-0 underperform their odds next game?",
    "Does a home red card hurt more in Ligue 1 than the Premier League?",
    "Did home advantage vanish more in Serie A's empty-stadium season?",
    "Are draws more common in December than in August?",
    "Do away sides get more yellow cards in front of big crowds?",
    "Is 1-1 at half-time likelier to become an away win in La Liga?",
    "Do promoted teams earn more points early in the season than late?",
  ],
  cricket: [
    "Is a stumping more likely on the ball after a wide?",
    "Do Test wickets fall more often on the ball after a no-ball?",
    "Is caught-and-bowled more common in a Test's fourth innings?",
    "Is the IPL non-striker run out more often at the death?",
    "Does a new bowler's first over bring more wides in women's ODIs?",
    "Is a free hit hit for six more often in the IPL than in T20Is?",
    "After a T20 maiden, is the next over likelier to go for a boundary?",
    "Is hit wicket more common per ball in T20s than in Tests?",
    "Is a Test over's sixth ball likelier to take a wicket than its first?",
    "Does a batter get out more after two fours in a row than after two dots?",
    "In ODIs, is the ball after a wide more likely to go for four?",
    "Is lbw a bigger share of Test wickets in Asia than in England?",
    "Is the 19th over of a T20 more expensive than the 20th?",
    "Is the first over of a Test likelier to take a wicket than the second?",
  ],
  nba: [
    "Are left-corner threes made more often than right-corner threes?",
    "Do step-back threes go in less often than other jump-shot threes?",
    "Do bank shots beat regular jump shots from mid-range?",
    "Do centres hit threes better in the 4th quarter than in the 1st?",
    "On the second night of a back-to-back, do 4th-quarter threes drop off?",
    "Do floaters go in less often in the 4th quarter than in the 1st?",
    "Do starters with 5+ fouls post a worse plus-minus than starters with 0-1?",
    "Are hook shots more accurate from the left side of the paint?",
    "Do teams coming off 3+ days' rest lose more than teams on one day's rest?",
    "Are putback layups made more often than driving layups?",
    "Are alley-oops missed more often in the 4th quarter?",
    "Do teams shoot free throws worse on the second night of a back-to-back?",
    "Do end-of-quarter heaves go in more often in the 3rd than in the 1st?",
    "Do guards finish at the rim better than centres in the last two minutes?",
  ],
};

export const SPORT_WORD = { football: "Football", cricket: "Cricket", nba: "NBA" };

// a shuffled deck per sport (in list order for filming), so presses don't repeat until every question has been shown
const decks = {};
export function nextNiche(sport, ordered = false) {
  if (!decks[sport] || !decks[sport].length) {
    const d = NICHE[sport].slice();
    if (ordered) d.reverse();  // film mode: the list order, first question first
    else for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
    decks[sport] = d;
  }
  return `${SPORT_WORD[sport]}: ${decks[sport].pop()}`;
}
