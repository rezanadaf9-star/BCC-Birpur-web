# Mobile homepage and Word formatting update

The phone navigation centers Contact in its own row. A vertical swipe directly over an Events card scrolls the page. A horizontal swipe changes photos, as do the navigation buttons and arrow keys.

## Word documents

Import DOCX in the Study Notes editor or choose a DOCX when uploading a file to Notes or Homework. Word files may be up to 6 MB. Notes and Homework store a formatted preview alongside the original in the same class-protected Storage folder. The viewer loads the preview directly and requests the original when someone chooses Download. Publishing a Study Notes import stores structured content. The original DOCX stays outside public access. Re-import older Study Notes from Word if their previous import lost formatting.

The shared reader preserves supported paragraph alignment, spacing, line height, indentation, line breaks, page breaks, typefaces and sizes, bold, italic, underline, strikethrough, colour, highlights, superscript and subscript. It handles mixed-script text and right-to-left paragraphs, lists, common equations as MathML, merged table cells, and supported embedded images at their authored width and paragraph alignment.

This is a responsive reader. Exact Word pagination, floating or layered objects, revision and comment markup, advanced table formatting, and specialized Word effects may differ or be omitted. Source fonts are used when available on the reader's device.

## Release and verification

Deploy Hosting, Cloud Functions, and Cloud Storage rules together after verifying them on a test project. Live sign-in and data require the project's public Firebase web settings. Keep private deployment credentials out of the ZIP and browser.

Verification used an example DOCX based on the supplied screenshot. Browser checks exercised the three readers, the centered image, Word download, login card, menu position and both swipe directions in the event carousel. Local Firebase emulator checks covered document publication and class-restricted access to Notes and Homework previews.
