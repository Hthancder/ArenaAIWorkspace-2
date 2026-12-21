// Library's explicit “Search online” action can precede Search's first mount or
// wake an already visited, suspended tab. The handoff lives only until that activation.
let pending: string | undefined;

export const SearchNav = {
  open(text: string) {
    pending = text;
  },
  take() {
    const text = pending;
    pending = undefined;
    return text;
  },
};
