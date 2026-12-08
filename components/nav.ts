// Remembers whether the album page was opened from the list, so "back" can use
// history.back() (keeps iOS swipe-back and scroll position consistent).
let fromList = false;

export function markFromList() {
  fromList = true;
}

export function consumeFromList(): boolean {
  const v = fromList;
  fromList = false;
  return v;
}
