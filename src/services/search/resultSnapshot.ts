import type { SearchReport } from '../discovery/searchBroker';
import {browseCatalogueTracks} from './deviceSearch';

export type SearchSnapshot = SearchReport & {
  scope: string; attempt: string; retained: boolean; recovered: boolean;
  /** The album lane was initially down: don't insert a new rail above songs. */
  albumsAfterSongs: boolean;
};

export function failedSearchLanes(feed:SearchSnapshot|null,scope:string) {
  return feed?.scope===scope?Object.keys(feed.sources).filter(id=>feed.sources[id]==='failed'):[];
}

/** A retry is a new request but not a new reading surface. Keep one usable
 * snapshot, never mix catalogues across query, source filter or audience. */
export function settleSearch(
  previous: SearchSnapshot | null, scope: string, attempt: string,
  report: SearchReport, tried:readonly string[] = [], allSources=false,
): SearchSnapshot {
  const prior=previous?.scope===scope?previous:null;
  // Failed lanes had no usable rows in the previous broker response.
  // Healthy rows keep their order; a recovered source only adds new rows.
  if(prior&&tried.length&&tried.every(id=>prior.sources[id]==='failed')){
    const sources={...prior.sources,...report.sources};
    const success=Object.values(sources).some(result=>result==='succeeded');
    const failure=Object.values(sources).some(result=>result==='failed');
    const status=success?(failure?'partial':'ok'):failure?'unavailable':'skipped';
    // A recovering source may resolve two credible releases of a title
    // that had one ordinary alias. Do not remove the row already under a
    // listener's finger just because the newcomer improved the catalogue.
    const existing=new Set(prior.tracks.map(track=>JSON.stringify([track.source,track.id])));
    const tracks=report.tracks.length?[...prior.tracks,...browseCatalogueTracks([...prior.tracks,...report.tracks],allSources)
      .filter(track=>!existing.has(JSON.stringify([track.source,track.id])))]:prior.tracks;
    const ids=new Set(prior.albums.map(album=>album.id));
    return {scope,attempt,sources,status,tracks,albums:report.albums.length?
      [...prior.albums,...report.albums.filter(album=>!ids.has(album.id))]:prior.albums,
      retained:failure&&!!(prior.tracks.length||prior.albums.length),
      recovered:status==='ok',albumsAfterSongs:prior.albumsAfterSongs};
  }
  if(prior&&report.status==='unavailable'&&!report.tracks.length&&!report.albums.length&&
    (prior.tracks.length||prior.albums.length)){
    return {...prior,attempt,status:report.status,retained:true,recovered:false};
  }
  return {...report,scope,attempt,retained:false,recovered:false,
    albumsAfterSongs:report.status==='partial'&&!!report.tracks.length&&!report.albums.length};
}
