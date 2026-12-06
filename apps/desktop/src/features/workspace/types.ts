import type { Bookmark, ContentType, IdentityPack, ReadState } from '@tessel/core';

export type FeedViewMode = IdentityPack['layout']['defaultFeedView'];

export type WorkspaceNavFilter =
  | { kind: 'all' }
  | { kind: 'inbox' }
  | { kind: 'later' }
  | { kind: 'archived' }
  | { kind: 'pinned' }
  | { kind: 'topic'; topicId: string }
  | { kind: 'collection'; collectionId: string }
  | { kind: 'tag'; tagId: string }
  | { kind: 'content_type'; contentType: ContentType };

export interface LibraryCounts {
  all: number;
  inbox: number;
  later: number;
  archived: number;
  pinned: number;
  byTopic: Record<string, number>;
  byCollection: Record<string, number>;
  byTag: Record<string, number>;
}

export interface BookmarkTriageActions {
  onTogglePin: (bookmarkId: string) => void;
  onSetReadState: (bookmarkId: string, readState: ReadState) => void;
  onOpenBookmark: (bookmark: Bookmark) => void;
}
