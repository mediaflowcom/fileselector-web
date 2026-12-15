# Change log
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)

# 2.8.0 Unreleased

### Added
- SVG cleaning. Before an SVG is delivered it is read back and everything that can run code is
  removed (`<script>`, `<foreignObject>`, `on…` attributes, `javascript:` links), as are external
  `href`s. External `url()` in CSS is not removed. The file object gets `svgContent` (the cleaned SVG) and
  `svgSanitized`; `url` still serves the original, so integrations must use `svgContent`. A notice
  in the edit view says when something was removed. New events `svgSanitized` and
  `svgCleaningFailed`. See README, "SVG cleaning".
- `npm test` runs unit tests (Node's test runner with jsdom).
- Loop checkbox in the video settings: the embed code loops the video. `loop` is returned in the
  success callback and read back from `selectedFile.loop`.
- `setFilename` setting (default `true`): `false` hides the filename field in the cropper.
  The success callback's `filename` still uses the file's own name.
- `selectedFileReady` event, fired once for the file passed as `selectedFile`: `{ id, status: 'ready', canUse }`
  when its info panel is shown (`canUse` is `false` when "Use this file" is blocked by permissions, license or
  CDN), or `{ id, status: 'failed', reason, error }` when it can't be shown (`reason` `FILE_NOT_FOUND` or
  `FILE_LOAD_FAILED`). Not fired if the user first clicks another file or "Use this file", or the file list changes.
- `useFile()`: does what "Use this file" does for the file in the info panel, so an integration can go on to the
  format step. Returns `false` and does nothing until the panel is ready, while the view it opens is shown, or when
  the file can't be used.
- Test page: "Preselected file" field.
- `confirm()`: does what the done button does, and returns what happened: `'started'`, `'refused'` (the view
  shows the user why), `'busy'` (a download is already running) or `'nothing'` (no file, or an image or video
  whose edit view isn't open; with `downloadFormat` `'original'` or `'stream'` it is delivered without that view
  and the answer is `'started'`). For integrations that confirm from their own button instead of reading
  `cropperviewVisible`, `movieviewVisible` and `cropperview.clickDone()`.
- `isDownloadInProgress()`: `true` from when `confirm()` answers `'started'` (also while it waits for the CDN check)
  until the file is delivered or the download fails; after the user goes back or picks another file, until the
  pending request ends. Replaces reading `isDownloading`.

### Changed
- GIF images are delivered as the original file, so animated GIFs keep their animation (they used
  to arrive as a still JPG: a cropped or resized rendering can't be a GIF). Their cropper hides
  the format and size rows; `forceAltText` still applies. Predefined formats, `downloadFormat: 'fixed'`,
  `defaults.imageDownloadFileType` and cropping don't apply to GIFs. With CDN on, a GIF gets no transform parameters (it used to be forced to WebP).
  The file object's `cropFormat` is `'0'` (the original) for GIFs.
- SVG files open the edit view without cropping: no crop box and no size or format fields, only
  file name, alt text, description and link. The file object has the user's edits, `url` points to
  the original SVG and `cropFormat` is left out. The edits are not saved in Mediaflow. Other vector
  files (EPS, AI) are delivered directly, as before.
- The `cropperViewReady` event now also fires for SVG files. There is no `cropper` then, and
  `cropperview.changeFormat` does nothing for an SVG.

### Fixed
- With `forceAltText`, alt text that is only spaces no longer counts as filled in. The field is cleared
  and the browser asks for an alt text, as it does for an empty field.
- A failing file usage call no longer stops the info panel from showing; the usage tab is empty instead.
- `clickDone()` called while an image's edit view is open now goes through that view with
  `downloadFormat: 'original'` too, so `forceAltText` applies and the user's file name, alt text and
  description are delivered (it used to deliver the file's own metadata from Mediaflow). For an image
  with its edit view open, `clickDone()` now returns the edit view's answer, as it already did for SVGs:
  `true` when delivery starts or waits for the CDN, `false` when the view refuses. It used to return
  `true` even when the view refused, and `false` when an `'original'` image was delivered without
  the CDN.
- `clickDone()` now returns `true` when a non-image file, or an image with `downloadFormat: 'original'` and no
  edit view open, starts downloading without the CDN (it returned `false`), and `false` when the video view is
  already fetching the embed code (it returned `true`).
- When getting a video's embed code fails, the download-failed message is shown and the done button, `clickDone()`
  and `confirm()` can be used again. They used to stay blocked, and a non-OK answer from the embed service could
  be delivered as a video without embed code.
- When a file was confirmed while the CDN check was still loading and the user picked another file, the file list
  changed or the edit view was opened before it finished, the other file, the file they moved away from or an edit-view
  download was delivered. Now nothing is delivered then.
- A press in the 5 ms between getting the download URL and the `success` callback no longer starts a second download,
  and neither does a second `clickDone()` with `downloadFormat: 'stream'` before the first `success`.
- With `permanentURL`, a second `clickDone()` while the permanent URL is still being fetched no longer starts a
  second download and a second `success`. When fetching the permanent URL fails, the download-failed message
  is shown (nothing happened before).
- A file clicked while another was still loading is no longer replaced by the slower one.
- Going back from the cropper now shuts the cropper down. Before, a cropper from an earlier image
  could show an enlargement warning or change the size fields in the next file's view when the
  window was resized.
- The file info panel no longer breaks, and "use file" is shown again, for an image whose Creative
  Commons license has no license type yet (`rightsInformation` is `null`). The type shows as not specified.
- Images picked with a default image size ("Use entire image", "Own format", "Crop freely" and the
  `cover`/`contain`/`originalSize` sizes) are converted to sRGB. A CMYK image without an embedded
  colour profile was delivered as CMYK and showed wrong colours on web pages. Predefined formats,
  including those from `downloadFormats`, are unchanged. Not applied with CDN on.
- `defaults.disableCropper: true` no longer throws a `TypeError` when the view opens with a default
  image size or a predefined format, or when "Use this file" is clicked. Without a cropper the
  image is cropped from the centre to the delivered size's aspect ratio, so it is not stretched,
  and `cropCoordinates` in the file object holds that crop. "Use entire image" delivers the file's
  own size, as it does with a cropper. Typing a width or height without a cropper still throws.
- With `defaults.disableCropper` and a `downloadFormat` other than `'original'`, `clickDone()` called
  while an image's edit view is open now goes through that view, as its "Use this file" does. It
  used to return `false` and deliver nothing, or with `downloadFormat: 'stream'` deliver the id-only
  stream object instead of the image.
- A network error while the edit view downloads the file no longer blocks every later "Use this file" and
  `clickDone()`; the download-failed message is shown and the button can be used again. A failed download no
  longer shows the button as done. When getting the file's download URL fails, the button can now be used again too.
  An empty answer when getting the download URL, or one without a URL, now shows the download-failed message
  (outside the edit view, an answer without a URL used to deliver the file with no `url`). In the edit view it also
  lets the button be used again; it used to block every later download.
- A download the edit view started is dropped when the user goes back before it finishes. It used to be
  delivered anyway, after the user had left the view, and with the id and metadata of the next file if one
  had been opened by then. The crop and size are now taken when "Use this file" is clicked.

# 2.7.0 2026-11-17

### Added
- `getAccessToken` and `getIntegrationAccessToken` settings (`auth: 'accesstoken'`): async callbacks
  that return a token (string or `{ access_token, expires_in, token_type }`) from the integration's backend.
  The token is renewed before it expires and on a `401`, and the request is retried once. Static
  `accesstoken` / `integrationAccesstoken` still work as before. See README, "Authentication".
- Test page: "Access tokens – integration creates tokens" mode, backed by a mock integration backend in
  the dev server (`devtools/mockIntegrationBackend.js`, `POST /mock-integration/token`). Options for token
  delivery, integration token on/off, a short token lifetime and a username field (was hard-coded `optiadmin`).
- `hideFreeFormats` setting (default `false`): hides "Use entire image", "Own format" and
  "Crop freely" in the cropper so only predefined formats can be chosen. Ignored when there
  are no predefined formats.
- `useCdn` setting (default `false`): CDN support is opt-in per integration. Without `useCdn: true`
  the CDN is never used and `users/me` / `cdn/resources` are not called.
- `mediaId` in the file object for images (previously only for non-image files).
- File object fields that the Asset Migration Service (AMS) file object also has, so a picked file and a
  migrated ImageVault asset have the same shape: `isMediaflowAsset` (always `true`), `type`, `filesize`,
  `thumbPreview`, `smallPreview`, `mediumPreview`, `isCropped` (images; `true` when the crop box does not
  cover the whole image) and, with CDN delivery, a top-level `resourceId` (same as `cdn.resourceId`).
- Test page preset "CDN, useCdn: true (with file preview)".
- CDN support. At start-up `isUsingCDN()` decides whether the Mediaflow CDN is used:
  it is when the customer's `activeModules` (`users/me`) contains `cdn` (`cdnId` 2 for now). When it is, a CDN resource is created
  (`POST /1/cdn/resources`) for the selected file and the file object's `url` is the
  stable CDN URL. Crop, size and format are appended as transform parameters
  (`w`, `h`, `rg`, `fit`, `f`). A temporary download URL is never delivered when CDN is on.
- New `cdn` property on the file object: `{ resourceId, url, versionedUrl, status, params }`.
- New events `cdnResourceCreated` and `cdnError`.
- Optional `cdnWaitForReady` setting: wait until the CDN resource is `completed` before
  delivering.

### Changed
- `users/me` (AI search switch, video player themes, CDN check) uses a token issued without
  `username` when the integration passes a `username`. With 2.6.0 that call failed for such
  integrations, so the AI search switch and video player themes can now appear where they didn't
  before (hide the switch with `aiSearchDisabled: true`). Without a `username`, or with `mediaflowlogin`,
  the same token as the rest of the File Selector is used and no extra token is fetched.
- A request that gets `401` is retried once with a new token, in refresh-token mode or when a
  token callback is given. Static tokens without a callback behave as before.
- With CDN on, `downloads/{format}` is no longer called. A 503 when creating the CDN
  resource is retried once. Other failing CDN API calls and file
  types the CDN can't publish (fonts, Office documents, archives) show an error. The info
  panel disables "use file" for unsupported types.
- Video is not affected by CDN on/off.
- The API service accepts `202`/`204` responses, reports network errors to the error
  callback and passes the status and error body as a second argument.

# 2.6.0 2026-08-19

### Added
- Display-only AI content labels. Files labelled "Created by AI" or
  "Modified by AI" show an AI badge on grid thumbnails (next to the GDPR
  badge) and in the list view, with a tooltip containing the label and usage
  description, plus an AI label row in the file info panel. Label texts come
  from the shared `app.damInfo` dictionary (`aiLabel` / `aiLabelCreated` /
  `aiLabelModified`), fetched and cached like the existing `app.dateTime`
  dictionary.
- Pagination. 500 files per page.

### Changed
- Just scrolling the file view, header "sticky".
### Fixed
- Some minor code bugs.

# 2.5.0 2025-05-21

### Changed
- Month and weekday names are now loaded from the `app.dateTime` translation
  dictionary instead of hardcoded per-locale switches in `lang.js`. Translations
  are fetched in parallel with the existing `fileSelector` dictionary and cached
  in localStorage.
- Locale handling now uses hyphenated form (`sv-SE`) everywhere. Legacy
  underscore input (`sv_SE`) is still accepted from host configs and
  normalized on entry. `lang.locale()` now returns the hyphenated form.
- Search endpoint fallback list now includes `en-US`, `fr-FR`, and `it-IT`.
- Aligned the file selector UI with the mfui app design system: top
  bar, search field, folder tree, file grid button group, table
  header, tabs, primary button, scrollbars, file card radius, font
  family, and overall border colors.
- Replaced legacy SVG/PNG transparent checkerboard with two-tone
  conic-gradient on file thumbnails, file info preview, and cropper.
- Doubled `.mf-fileinfo` padding for breathing room.

### Added
- French (`fr-FR`) and Italian (`it-IT`) language support, including localized
  date formatting (day-month-year, 24h) and AI alt-text language picker.
- Include all metadata (custom fields, description, etc.) in the returned success object
- Include selected crop format by ID to the success object
- Add a `cropperViewReady` event, fired when the cropper view has been initialized
- Use the POST token endpoint when retrieving an access token

### Fixed
- Configurable account endpoint base URL for authentication
- Bugfix: Height metadata assignment in file selector callbacks were wrong
- Used translation key `general/downloadFailed` instead of hardcoded string

# 2.4.2 2025-12-17

### Fixed
- Extended `rootElement` support to all DOM queries for web component compatibility

# 2.4.1 2025-12-03

### Fixed
- Updated video iframe selector to support `rootElement` configuration.

# 2.4.0 2025-12-02
### Added
- Added German translations and updated German date formatting.

### Fixed
- Fixed bug where some buttons could have unintentional behavior due to not
  preventing the default behavior of the buttons.
- Fixed faulty URL validation function.

# 2.3.0 2025-10-20

### Changed
- New Mediaflow branding.

# 2.2.4 2025-10-14

### Changed
- Added support for `Keep Ratio` download preset

# 2.2.3 2025-10-08

### Changed
- Added support these font types: `ttf`, `otf`, `woff`, `woff2`, `eof`

# 2.2.2 2025-10-02

### Changed
- Added support for configurable rootElement in additional locations

# 2.2.1 2025-08-25

### Fixed
- Added checks for `canvasData` and `cropperData` to prevent errors when using File Selector without cropper.

# 2.2.0 2025-08-19

### Added
- Success callback object now includes `canvasWidth`, `canvasHeight`, `cropWidth`, `cropHeight`, and `cropCoordinates` with `x1`, `y1`, `x2`, `y2`.

# 2.1.2 2025-07-04

### Changed
- Added validation for users/me request.

# 2.1.1 2025-05-26

### Fixed
- getElementById => querySelector to support rootElement

# 2.1.0 2025-05-19

### Added
- Support `rootElement` setting to allow specifying a custom root element (instead of document)

# 2.0.1 2025-04-28

### Fixed
- RegEx for validating the navigation URL

# 2.0.0 2025-04-22

### Fixed
- Moved translations to the cloud
- Styling list view
- Navigation link description

# 1.9.0 2025-04-09

### Added
- Support for 'returnValue'. If you don't want to download the file, just get file info,
  you can specify 'returnValue': 'fileObject'. The default value is 'url'


# 1.8.2 2025-04-04

### Fixed
- Fix for downloadFormat: 'original'

# 1.8.1 2025-04-02

### Fixed
- Fix for 'downloadFormats' with a format with id = 0

# 1.8.0 2025-03-27

### Added
- Displaying dimensions for image in right pane
- New setting "useNavigationLink" - to enable adding an URL to the output data
- 'type' added to output json object, when clicking on a file  
Ex. type:'image', type:'video' etc.

### Fixed
- Updated code to work as wanted when getting embed code from server
- When using config.downloadFormat: 'original' we got w/h = 0. (Fixed in this version)
- Some minor css text alignments

# 1.7.0 2025-02-26

### Added
- Support for "svg" files.  
Note! Setting "permanentURL" must be true

# 1.6.0 2025-01-17

### Added
- If using any of the default "Image size:s" and the image file type is .webp,  
the image asset will now be .webp (previous just supported .png).
- Setting for default image asset file type:  
```defaults: {imageDownloadFileType: "webp"} - with valid file types ["jpg" | "png" | "webp"]```  
Applies to default "Image size:s" and has heigher priority than the above "rule".

### Fixed
- Missing null check on "me.config.defaults.format"

# 1.5.0 2025-01-10

### Added
- Support to serve "pdf" files via asset server when/if setting "permanentURL" = true.  
(This adds '&permalink=true' to the download url.)
- Ability to shrink (not crop) an image to "fit" (cover/contain) inside a container (ex. div).
Using setting "defaults" with parameters 'width', 'height' and 'format'.
- New "default" formats: -100 (cover), -101 (contain) and -102 (none).  
Only used in conjunction with "defaults". Ex. ..., defaults:{width: 300, height: 200, format: -100}, ...
(-102 'none' means - take the whole image as is with its original width and height).  
If "deafult.format" = [-100 | -101 | -102] then the corresponding format is added to the "format selector" via code.
- New setting "defaults.disableCropper" - explicitly says that the cropper should not be used. The view is still rendered but without the actual cropper.
- New setting "hideLeftPaneCropperFileData" to explicitly hide all file data when in cropper view (display:none on the table).  
(Notice that the fields cannot be omitted completely as the logic in the code still uses them.)  

#### Note:  
If "defaults.disableCropper" = true and "deafult.format" = [-100 | -101 | -102] then "clickDone()" is called automatically (as we do not want/need to do anything more with the image).

### Fixed
- Webpack build setting - now includes "presets".  
.css files now end up in ./css/ folder.
- Preset inheritance issue.

# 1.4.5 2024-12-13

### Fixed
- Video preview was not working in staging environment
- Video embed codes didn't work because streamapi has a new syntax för requesting embed codes

# 1.4.4 2024-11-21

### Added 
- Now showing transparent background for images with transparent background.
- The images are now displayed with slightly higher quality.
- Lazy loading
- 'aiAltTextDisabled' setting to explicitly disable AI alt text option.
- 'aiSearchDisabled' setting to explicitly disable AI search option.
- 'excludePrivateFolders' setting to exclude private folders in folder tree (api request flag).

### Fixed
- Minor UI fixes
- Alt text property was missing if setting downloadFormat="original"
- Crop area is maximized - stretching horizontally or vertically

# 1.4.3 2024-10-22

### Fixed
- Language fix for AI search

# 1.4.2 2024-10-22

### Fixed
- Fix for end-point that does not exist (api v. 3) - still displaying file info.

# 1.4.1 2024-10-22

### Fixed
- Bug with alt-text field not showing

# 1.4.0 2024-10-21

### Added 
- Now using grid layout in file view to make it responsive.
- Now showing file type in file card (and play icon on videos).
- 'selectedFolder' setting can be used separatly from 'selectedFile' to just open a folder.
- Support for alt text from AI  
(New setting 'aiAltTextLanguageCode' which can be used if the language of the current page being edited can be determined - else language selector drop-down in FS)
- FS_VERSION (current version from package.json) - to be used for cache-busting of css  
(Also displayed when hovering the logo)

# 1.3.0 2024-10-01

### Added 
- Support for showing, fetching and editing Description (new settings: 'setDescription', 'autosetDescription'. Both default: false )
- Added support for AI-search (api call to get setting from customers MF instance) - search button removed (press 'Enter')
- Added setting 'showDoneButtonWorkingFlow' (default false) to get feed-back where we can not close the FS in an plug-in (like Sitevision)

### Fixed
- Some minor CSS issues and face-lift.
- Translation

# 1.2.0 2024-06-03

### Added
- Updated theme to better match Mediaflow's new design
- Added ability to pick a video player theme
- Added ignorePermissionChecks setting to ignore file warnings in case we only want a reference to a file and not download it.

## 1.1.4 2024-05-22

### Fixed
- Fix for PNG format if using original format
- Fix for permanentURL and original image not giving a permanent url

## 1.1.3 2024-03-22

### Fixed
- Patch on callback for videos

## 1.1.2 2024-03-11

### Fixed
- Updated design to clearly indicate when Force Alt Text setting is turned on
- Small design updates to align with updated design for 4.0

## 1.0.4 2022-05-10

### Fixed
- Correct ratio when picked format use whole image
  
## 1.0.3 2022-03-07

### Fixed
- Fixed responsive view when dragging browser to smaller view

## 1.0.2 2022-02-21

### Added
- Added iframe title

## 1.0.1 2022-01-11

### Fixed
- Css fix for back button

## 1.0.0 2022-01-11

### Added
- Support for responsive fileselector
