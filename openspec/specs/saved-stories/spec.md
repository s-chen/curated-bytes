# saved-stories Specification

## Purpose

Lets readers keep stories for later in their own browser, and carry them to another browser without an account or a server.

## Requirements

### Requirement: Export saved stories
The Saved tab SHALL let the reader download all their saved stories as one JSON file. The file MUST hold a format version and, for each story, its saved date and everything needed to show it after it has left the news feed.

#### Scenario: Exporting
- **WHEN** the reader has saved stories and chooses Export on 22 December 2026
- **THEN** the browser downloads `curatedbytes-saved-2026-12-22.json` containing every saved story
- **AND** the saved list is unchanged

#### Scenario: Nothing to export
- **WHEN** the reader has no saved stories
- **THEN** Export is not offered

### Requirement: Import merges saved stories
The Saved tab SHALL let the reader import an exported file. Import MUST add the stories this browser doesn't have, with their original saved dates, and MUST NOT remove or change any story already saved.

#### Scenario: Importing into an empty browser
- **WHEN** a reader with nothing saved opens the Saved tab
- **THEN** Import is offered
- **AND** importing a file exported from another browser gives the same stories, saved dates and order

#### Scenario: Some stories are already saved
- **WHEN** the file holds a story this browser has already saved, with a different saved date
- **THEN** the story appears once and keeps this browser's saved date

#### Scenario: Order after a merge
- **WHEN** imported stories were saved between stories already in the list
- **THEN** the whole list is ordered by saved date, newest first

#### Scenario: Importing the same file twice
- **WHEN** the reader imports a file and then imports it again
- **THEN** the second import adds nothing

### Requirement: Imported stories are checked
Import SHALL treat the file as untrusted. It MUST skip a story that has no usable ID, title, web link, source or dates, and MUST clear any optional detail that isn't valid, so that no file can add an unsafe link or stop the Saved tab from showing.

#### Scenario: A story with an unsafe link
- **WHEN** a story's link is not an `http` or `https` address
- **THEN** that story is skipped and the others are imported

#### Scenario: A story with an unsafe discussion link
- **WHEN** a story is usable but its discussion link is not an `http` or `https` address
- **THEN** the story is imported without a discussion link

#### Scenario: A story with a broken saved date
- **WHEN** a story's saved date is not a real date
- **THEN** that story is skipped

#### Scenario: Wrong kinds of value
- **WHEN** a usable story's summary is not text or its publish date is not a real date
- **THEN** the story is imported without that detail, and the Saved tab still shows

#### Scenario: The same story twice in one file
- **WHEN** a file lists the same story more than once
- **THEN** it is added once

### Requirement: Import reports its result
After an import, the Saved tab SHALL say how many stories were added, were already saved and were skipped. The message MUST be announced to screen readers.

#### Scenario: Mixed result
- **WHEN** a file has 12 new stories, 3 already saved and 1 unusable
- **THEN** the tab says "12 added, 3 already saved, 1 skipped"

#### Scenario: Importing the same file again after a message
- **WHEN** the reader chooses the same file a second time
- **THEN** it is imported again and the message is updated

### Requirement: A failed import changes nothing
If a file can't be used or its stories can't be stored, the Saved tab SHALL say why, and the saved list MUST stay exactly as it was.

#### Scenario: Not an export file
- **WHEN** the reader chooses a file that isn't JSON or isn't a CuratedBytes export
- **THEN** the tab says it isn't a CuratedBytes export and nothing changes

#### Scenario: A newer format
- **WHEN** the file has a format version this site doesn't know
- **THEN** the tab says the file comes from a newer version and nothing changes

#### Scenario: Storage is full or unavailable
- **WHEN** the browser refuses to store the merged list
- **THEN** the tab says the stories couldn't be saved and nothing changes
