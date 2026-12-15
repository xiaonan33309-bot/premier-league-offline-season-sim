import '../Touchline/Resources/feeds.js';
import {wikiRevisions} from './wiki.mjs';

export async function fetchPublicBookings(season) {
  const reports=Feeds.publicBookings(season.clubs,season.players,season.fixtures,await wikiRevisions('en',Feeds.bookingPages()));
  if(!Object.keys(reports).length)throw Error('No verified 2026/27 booking reports in the requested pages');
  return reports;
}
