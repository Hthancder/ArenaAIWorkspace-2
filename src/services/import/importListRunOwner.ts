/** Only the latest list-import query may publish matches into the current editor. */
export function createImportListRunOwner(){
  let generation=0;
  return {
    begin(){return ++generation;},
    cancel(){generation++;},
    isCurrent(run:number){return run===generation;},
  };
}
