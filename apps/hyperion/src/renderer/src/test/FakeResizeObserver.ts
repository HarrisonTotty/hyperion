/**
 * In-memory stand-in for the browser `ResizeObserver`, which jsdom lacks, letting tests say when
 * layout has changed.
 *
 * @remarks
 * `test/setup.ts` stubs it in for every test. jsdom has no layout, so a test that needs a size
 * stubs the size it reads (such as `clientHeight`) and then calls {@link FakeResizeObserver.resizeAll}.
 */
export class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];

  readonly observed = new Set<Element>();

  constructor(readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }

  /** Reports a resize to every observer that watches an element, as the browser does after layout. */
  static resizeAll(): void {
    for (const observer of FakeResizeObserver.instances) {
      if (observer.observed.size > 0) {
        observer.callback([], observer);
      }
    }
  }

  /**
   * Reports a resize of every element each observer watches, an entry for each, as the browser
   * does after layout: for an observer that reads its entries' targets.
   */
  static resizeObserved(): void {
    for (const observer of FakeResizeObserver.instances) {
      if (observer.observed.size > 0) {
        observer.callback([...observer.observed].map(entryOf), observer);
      }
    }
  }

  observe(target: Element): void {
    this.observed.add(target);
  }

  unobserve(target: Element): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.observed.clear();
  }
}

/** An entry for `target`'s resize, its boxes empty, as jsdom lays nothing out. */
function entryOf(target: Element): ResizeObserverEntry {
  return {
    target,
    contentRect: new DOMRect(),
    borderBoxSize: [],
    contentBoxSize: [],
    devicePixelContentBoxSize: [],
  };
}
