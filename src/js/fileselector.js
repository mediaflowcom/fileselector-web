/* Mediaflow File Selector */

import MFAPI from "./services/api";
import lang from "./services/lang";
import {initTranslations} from "./services/translations";
import foldertree from './modules/foldertree';
import fileview from './modules/fileview';
import fileinfo from './modules/fileinfo';
import cropperview from './modules/cropperview';
import movieview from './modules/movieview';
import toparea from './modules/toparea';
import { getCdnMode, isCdnSupported, isDownloadDenied, isVideo, showCdnError, publish } from './services/cdn';
import { assetFields, withCdn } from './helpers/fileresult';
import { isSvg } from './helpers/filetype';
import { addCleanedSvg, showSvgCleaningError } from './services/svgcleaning';
import { FILE_NOT_FOUND, failureReasonOf } from './helpers/failurereason';
import { STARTED, REFUSED, BUSY, NOTHING } from './helpers/confirmoutcome';
import { hasDownloadURL } from './helpers/downloadreply';

import "../css/cropper.min.css";
import "../css/fileselector.css";

const CDN_MODULE = 'cdn'; // activeModules value that enables the CDN

/** config.selectedFile (an id or { id }, either may be a numeric string) as a number, -1 when there is none. */
function selectedFileIdOf(selectedFile) {
	const id = Number(typeof selectedFile === 'object' && selectedFile !== null ? selectedFile.id : selectedFile);
	return id > 0 ? id : -1;
}

/**
 * API client for integration-level calls such as users/me, which fail with a token issued for a mapped
 * user (username). Everything else (files, folders, CDN, …) keeps using the main client (me.api).
 * A separate client (with its own token) is only created when the integration token differs from the
 * user token; otherwise the main client is reused, so no extra token is fetched.
 * - auth 'accesstoken':
 *   - config.getIntegrationAccessToken given: that callback renews the token (config.integrationAccesstoken,
 *     if given, is used first).
 *   - only config.integrationAccesstoken given: that static token (a token issued without username), never renewed.
 *   - neither: the main client (same token / getAccessToken callback).
 * - refresh token auth: with a username, a client that fetches its own token for the same key without
 *   username; without a username, the main client.
 * - mediaflowlogin: the main client (same session).
 */
function createIntegrationApi(config, mainApi) {
	if (config.auth === 'mediaflowlogin') {
		return mainApi;
	}
	if (config.auth === 'accesstoken') {
		const hasStaticToken = typeof(config.integrationAccesstoken) === 'string' && config.integrationAccesstoken.length > 0;
		if (typeof(config.getIntegrationAccessToken) === 'function') {
			return MFAPI(config.apiBase, Object.assign({}, config, {
				accesstoken: hasStaticToken ? config.integrationAccesstoken : '',
				getAccessToken: config.getIntegrationAccessToken
			}));
		}
		if (hasStaticToken) {
			// Never fall back to getAccessToken here: it returns the user-mapped token.
			return MFAPI(config.apiBase, Object.assign({}, config, {
				accesstoken: config.integrationAccesstoken,
				getAccessToken: undefined
			}));
		}
		return mainApi;
	}
	if (typeof(config.username) === 'string' && config.username.length > 0) {
		return MFAPI(config.apiBase, Object.assign({}, config, { username: undefined }));
	}
	return mainApi;
}

export default class FileSelector {
	constructor(item, config) {
		const me = this;

		if(typeof(config) !== 'object') {
			console.error("missing or invalid config object");
			return;
		}
		if(typeof(config.success) !== 'function') {
			console.error("missing or invalid parameter: success");
			return;
		}
		if(typeof(item) === 'string') {
			item = document.getElementById(item); 
		}
		if(!item) {
			console.error("missing or invalid element");
			return;
		}
		if(typeof(config.downloadFormat) !== 'string' || (config.downloadFormat!='fixed' && config.downloadFormat!='both' && config.downloadFormat!='original' && config.downloadFormat!='stream'))
			config.downloadFormat = 'mediaflow';
		if((config.downloadFormat === 'fixed' || config.downloadFormat === 'both') && (typeof(config.downloadFormats) !== 'object' || !(config.downloadFormats.length))) {
			console.error("missing or invalid downloadFormats");
			return;
		}
		if(config.auth === 'accesstoken'
			&& (typeof(config.accesstoken) !== 'string' || config.accesstoken.length<1)
			&& typeof(config.getAccessToken) !== 'function') {
			console.error("missing config.accesstoken or config.getAccessToken");
			return;
		}
		if(config.auth === 'accesstoken' && config.useCdn === true
			&& typeof(config.getIntegrationAccessToken) !== 'function'
			&& (typeof(config.integrationAccesstoken) !== 'string' || config.integrationAccesstoken.length<1)) {
			console.warn("useCdn: no integrationAccesstoken / getIntegrationAccessToken given; users/me is called with the user token and fails if that token is issued for a username");
		}

		if(typeof(config.apiBase) !== 'string' || config.apiBase.length<10 || config.apiBase.substring(0,4) !== 'http') {
			config.apiBase = "https://api.mediaflow.com/1";
		}

		if(typeof(config.oauthBase) !== 'string' || config.oauthBase.length<10 || config.oauthBase.substring(0,4) !== 'http') {
			var apiBaseMatchesMediaflowHost = config.apiBase.match(/^(https?:\/\/)api(\.[^/]+)(?:\/.*)?$/);
			if(apiBaseMatchesMediaflowHost) {
				config.oauthBase = apiBaseMatchesMediaflowHost[1] + 'accounts' + apiBaseMatchesMediaflowHost[2];
			} else {
				config.oauthBase = config.apiBase;
			}
		}

		// OAuth token endpoint (can be overridden with config.oauthTokenUrl, e.g. a relative dev-proxy path).
		if(typeof(config.oauthTokenUrl) !== 'string' || config.oauthTokenUrl.length === 0) {
			config.oauthTokenUrl = config.oauthBase + '/oauth2/token';
		}
	  
		if(typeof(config.locale) !== 'string' || config.locale.length !== 5)
		  config.locale = 'sv-SE';
		else
		  config.locale = config.locale.replace(/_/g, '-'); // normalize legacy 'sv_SE' to 'sv-SE'

        (async () => {
          me.folders = []; // folderTree
          me.files = [];   // files currently listed
          me.file = {};    // file object for currently selected file
          me.canUseFile = false; // set once the info panel for me.file is ready
          me.item = item;
          me.config = config;
          await initTranslations(me.config.locale); // init before use!!!
          me.lang = lang(me.config.locale);
          me.isDownloading = false;
          me.api = MFAPI(config.apiBase, config);
          // Integration-level calls (users/me) fail with a user-mapped token, so they use their own client:
          // see createIntegrationApi().
          me.integrationApi = createIntegrationApi(config, me.api);
          me.cdn = { pending: true, enabled: false, cdnId: null, error: null };
          me.cdnReady = me._initCdn();
          me.version = FS_VERSION;
          me._setupResponsiveUI();
          me._buildUI();		
          me._init();
          me._render();
          me._getMarkings();
        })();

		//add link to server css
		if (!document.getElementById('mf_fileselector_css')) {
			var link = document.createElement('link');
			link.rel = 'stylesheet';
			link.type = 'text/css';
			link.id = 'mf_fileselector_css';
			link.href = `https://mfstatic.com/css/fileselector.min.css?v=${FS_VERSION}`;
			document.getElementsByTagName('head')[0].appendChild(link);
		}
	}

	/**
	 * Decides whether the CDN shall be used and retrieves the cdnId (this.cdn.cdnId).
	 * CDN is used when the customer has the 'cdn' module active.
	 * A failing call or an unexpected response throws (-> CDN_INIT_FAILED in _initCdn).
	 * @returns {Promise<boolean>}
	 */
	async isUsingCDN() {
		const me = this;
		const result = await new Promise(function(resolve, reject) {
			me.integrationApi.get('users/me?fields=activeModules', resolve, function(message, info) {
				reject({ message: message, status: info?.status, body: info?.body });
			});
		});

		if (!Array.isArray(result) || !result[0] || !Array.isArray(result[0].activeModules)) {
			throw { message: 'ERR:GET,users/me,INVALID_RESPONSE', body: result };
		}
		me.cdn.cdnId = 2; // TODO: fetch the cdnId from the Mediaflow API when the source is known
		return result[0].activeModules.includes(CDN_MODULE);
	}

	/**
	 * @private
	 * Runs isUsingCDN() once at start-up. A failure is shown right away; since the customer's
	 * CDN choice is then unknown, every later selection shows the error again instead of delivering.
	 *
	 * CDN is opt-in per integration: unless config.useCdn === true, the CDN is off and neither
	 * users/me nor cdn/resources is called (behaviour identical to 2.6.0). The file selector is
	 * loaded live by every installed integration, so integrations that don't handle CDN URLs
	 * must never receive them.
	 */
	async _initCdn() {
		const me = this;
		if (me.config.useCdn !== true) {
			me.cdn.enabled = false;
			me.cdn.pending = false;
			return;
		}
		try {
			me.cdn.enabled = (await me.isUsingCDN()) === true;
		} catch (e) {
			me.cdn.enabled = false;
			me.cdn.error = e || 'ERR:CDN,INIT';
			showCdnError(me, me.file, 'CDN_INIT_FAILED', e);
		}
		me.cdn.pending = false;
	}

	folderClick(me, idx) {
		me._cancelSelectedFile();
		if(typeof(me.config.events)==='function') {
		  me.config.events('folderClick', {id:me.folders[idx].id, name:me.folders[idx].name});
		}
		fileview.showFolder(me, idx,null);
	}
  
	fileClick(me, idx, issearch, fileId) {
		var id = fileId != null ? fileId : me.files[idx].id;
		var file = idx >= 0 ? me.files[idx] : { id: id };
		if (id !== me.pendingSelectedFileId) {
			me._cancelSelectedFile();
		}
		if(typeof(me.config.events) === 'function')
		  me.config.events('fileClick', {id: file.id, name: file.name, mediaId: file.mediaId, isSearch: issearch, type: file.type ? file.type.type : undefined});
		me.fileinfo.showInfo(me, id);
		me.item.dataset.activeView = "file"; // change activeview for mobile
	}

	btnSelectClick(me) {
		me._cancelSelectedFile();
		if (typeof (me.config.events) === 'function') {
			me.config.events('fileSelected', { id: me.file.id, name: me.file.name });
		}

		if (me.config.returnValue === 'fileObject') {
			me.clickDone();
			return;
		}

		if (me.file.type.type === 'image' || isSvg(me.file)) {
			// The user moved on to the edit view; a delivery still waiting for the CDN check must not follow.
			me.cdnWaitConfirm = null;
			me.cropperview.showCropper(me);
		} else if (me.config.downloadFormat === 'original' && me.file.type.type !== 'video') {
			me.clickDone();
		} else if (me.file.type.type === 'video' && me.config.downloadFormat !== 'stream') {
			movieview.showMovieView(me);
		} else {
			me.clickDone();
		}
	}
  
	btnBackClick(me) {
		if(typeof(me.config.events)==='function')
		  me.config.events('fileDeselected', {});
		if(me.file.type.type == 'image' || isSvg(me.file))
		   me.cropperview.hideCropper(me);
		if(me.file.type.type == 'video')
		   movieview.hideMovieView(me);		   
	}

	btnSearchClick(me, txt, includeAiSearch) {
		me._cancelSelectedFile();
	    fileview.showSearchResults(me, txt, includeAiSearch);
	}

	/**
	 * @public
	 * Does what "Use this file" does for the file in the info panel. Returns false and does nothing
	 * until that panel is ready (see the selectedFileReady event), when the file can't be used, or while
	 * the cropper, SVG edit or video view is open.
	 */
	useFile() {
		const me = this;
		if (me.canUseFile !== true || me.cropperviewSession || me.movieviewVisible) {
			return false;
		}
		me.fileinfo.btnClick(me, null, null, me.fileinfo);
		return true;
	}

	/**
	 * @private
	 * Fires selectedFileReady once, for the file passed as config.selectedFile.
	 */
	_settleSelectedFile(fileId, result) {
		const me = this;
		if (me.pendingSelectedFileId == null || me.pendingSelectedFileId !== fileId) {
			return;
		}
		me._cancelSelectedFile();
		if (typeof(me.config.events) === 'function') {
			me.config.events('selectedFileReady', Object.assign({ id: fileId }, result));
		}
	}

	/**
	 * @private
	 * Drops the pending selectedFileReady: the user did something else first.
	 */
	_cancelSelectedFile() {
		this.pendingSelectedFileId = null;
	}

	/**
	 * @private
	 */
	_init() {
		const me = this;
		const selectedFileId = selectedFileIdOf(me.config.selectedFile);
		me.pendingSelectedFileId = selectedFileId > 0 ? selectedFileId : null;
		fileview.init(me, me.fileClick);
		foldertree.init(me, me.folderClick);

		me.fileinfo = fileinfo;
		me.fileinfo.init(me, me.btnSelectClick);

		me.cropperview = cropperview;
		me.cropperview.init(me, me.btnBackClick);

		toparea.init(me, me.btnSearchClick);
		if(me.config.selectedFile && typeof me.config.selectedFile === 'object' && me.config.selectedFile.basetype === 'video') {
		   var autoPlay = me.config.selectedFile.autoPlay === undefined ? false : me.config.selectedFile.autoPlay;
		   var startTime =  me.config.selectedFile.startTime === undefined ? false : me.config.selectedFile.startTime;		   
		   var loop = me.config.selectedFile.loop === true;
		   var embedMethod = me.config.selectedFile.embedMethod;
		   if(autoPlay === undefined) {
			   if(me.config.allowJSVideo) 
			     embedMethod = 'javascript';
			   else
			     embedMethod = 'iframe';
		   }
		   movieview.init(me, me.btnBackClick, embedMethod,startTime, autoPlay, loop); 
		}
		else {
		   var method = 'javascript';
		   if(me.config.allowJSVideo === false)
		     method = 'iframe';
		   if(me.config.allowIframeVideo === false)
		     method = 'javascript';
		   movieview.init(me, me.btnBackClick,method,0,false,false);
		}
		return me;
	}		

	/**
	 * @private
	 * called by foldertree when folders are loaded
	 */              
	_setInitialFile(id, folderid, callback) {
		id = selectedFileIdOf(id);

		if(id < 0 && !folderid) {
			callback();
			return;
		}		
		const me = this;
		if(!folderid) {
			me.api.get('file/' + id + '/folders', function(o) {
				if(o.length>0) {
					me._showInitialFile(o[0].id, id);
				} else {
					me._settleSelectedFile(id, { status: 'failed', reason: FILE_NOT_FOUND, error: '' });
				}
				callback();
			}, function(message, info) {
				me._settleSelectedFile(id, { status: 'failed', reason: failureReasonOf(info), error: String(message) });
				callback();
			});
		}
		else {
			me._showInitialFile(folderid, id);
			callback();
		}
	}

	/**
	 * @private
	 */
	_showInitialFile(folderId, fileId) {
		const me = this;
		if (!me.folders.some((folder) => folder.id === folderId)) {
			me._settleSelectedFile(fileId, { status: 'failed', reason: FILE_NOT_FOUND, error: '' });
			return;
		}
		me._revealFolder(folderId);
		me.showFolder(folderId, fileId);
	}

	/**
	 * @private
	 */
	_getMarkings(){
		const me = this;
		me.api.get('marks', function(o) {
			me.markings = o;
		}, function(o) {	
			console.error('Error: Failed to get marks data');
		});
	}

	/**
	 * @private
	 */
	_buildUI() {
		const me = this;

		me.item.classList.add("mf_container");

		me.topArea = document.createElement('div');
		me.topArea.style.position = 'absolute';
		me.topArea.style.left = '0';
		me.topArea.style.right = '0';
		me.topArea.style.top = '0';		
		me.topArea.style.height = '50px';
		me.topArea.className = 'mf_topArea';
		me.item.appendChild(me.topArea);

		me.foldertreeArea = document.createElement('div');
		me.foldertreeArea.style.position = 'absolute';
		me.foldertreeArea.style.left = '0';
		me.foldertreeArea.style.top = '50px';
		me.foldertreeArea.style.bottom = '0';
		me.foldertreeArea.style.width = '250px';
		me.foldertreeArea.style.overflow = 'auto';
		me.foldertreeArea.className = 'mf_foldertreeArea';
		me.item.appendChild(me.foldertreeArea);

		me.fileviewArea = document.createElement('div');
		me.fileviewArea.style.position = 'absolute';
		me.fileviewArea.style.left = '250px';
		me.fileviewArea.style.top = '50px';
		me.fileviewArea.style.bottom = '0';
		me.fileviewArea.style.right = '300px';
		me.fileviewArea.style.overflow = 'hidden';
		me.fileviewArea.className = 'mf_fileviewArea';
		me.item.appendChild(me.fileviewArea);

		me.fileinfoArea = document.createElement('div');
		me.fileinfoArea.style.position = 'absolute';
		me.fileinfoArea.style.right = '0';
		me.fileinfoArea.style.top = '50px';
		me.fileinfoArea.style.bottom = '0';
		me.fileinfoArea.style.width = '300px';
		me.fileinfoArea.className = 'mf_fileinfoArea';
		me.item.appendChild(me.fileinfoArea);

		me.cropperArea = document.createElement('div');
		me.cropperArea.style.position = 'absolute';
		me.cropperArea.style.right = '0';
		me.cropperArea.style.left = '0';
		me.cropperArea.style.top = '0';
		me.cropperArea.style.bottom = '0';
		me.cropperArea.style.backgroundColor = '#fff';
		me.cropperArea.style.display = 'none';
		me.cropperArea.className = 'mf_cropperArea';
		me.item.appendChild(me.cropperArea);

		me.movieArea = document.createElement('div');
		me.movieArea.style.position = 'absolute';
		me.movieArea.style.right = '0';
		me.movieArea.style.left = '0';
		me.movieArea.style.top = '0';
		me.movieArea.style.bottom = '0';
		me.movieArea.style.backgroundColor = '#fff';
		me.movieArea.style.display = 'none';
		me.movieArea.className = 'mf_movieArea';
		me.item.appendChild(me.movieArea);

		return me;
	}	

	/**
	 * @private
	 */
	_render() {
		const me = this;
	}

	/**
	 * @public
	 */
	showFolder(id, selectedFile) {
		var i, l, idx = -1;
		const me = this;

		l = me.folders.length;
		for(i=0; i<l; i++) {
			if(me.folders[i].id === id) {
				idx = i;
				break;
			}
		}
		if(idx >= 0) {		
			if(selectedFile)
			   fileview.showFolder(me, idx,selectedFile);
			else
			   fileview.showFolder(me, idx,null);
		}
	}

	/**
	 * @private
	 */
	_revealFolder(id) {
        var me = this;
		var idx=-1;
		for(var i=0;i<me.folders.length;i++) {
		   if(me.folders[i].id === id) {
			 idx = i;
			 break;
		   }
		}
		if(idx >=0) {
		   me.folders[idx].open = true;       
		   me.selectedFolder = idx;
		   var d= me.folders[idx].depth;;
		   if(me.folders[idx].depth > 0) {
			 for(var j=idx-1; j >=0 && me.folders[j].depth>=0; j--) {
			   if(d != me.folders[j].depth)
				 me.folders[j].open=true;
			   
			   while(me.folders[j].depth > d && j>=0) {
				j--;
			   }
			   d = me.folders[j].depth;
			   if(me.folders[j].depth == 0)
				  break;
			 }
		   }
	
		}
	  }

	
	/**
	 * @public
	 * Does what the done button does. Returns 'started', 'refused' (the view shows the user why), 'busy' (a download
	 * is already running) or 'nothing' (no file, or an image or video whose edit view isn't open and that
	 * downloadFormat 'original' or 'stream' doesn't deliver without it).
	 */
	confirm() {
		const me = this;
		if(me.file.id) {
			if (me.config.returnValue === 'fileObject') {
				me.config.success(me.file);
				return STARTED;
			}
			// The edit view holds the user's filename, alt text and description; the original-file path below would drop them.
			if(me.cropperviewVisible) {
				return me.cropperview.confirm(me);
			}
			if((me.file.type.type != 'image' && me.file.type.type != 'video') || me.config.downloadFormat === 'original') {
				if(me.isDownloading)
					return BUSY;
				// Video is never routed to the CDN
				if (!isVideo(me.file)) {
					const cdnMode = getCdnMode(me);
					if (cdnMode === 'pending') {
						// me.file changes only once a newly clicked file has loaded; the load token changes on the click.
						const confirmedLoad = me.fileInfoLoad;
						const cdnWait = me.cdnWaitConfirm = {};
						me.isDownloading = true;
						me.cdnReady.then(function() {
							me.isDownloading = false;
							if (me.fileInfoLoad === confirmedLoad && me.cdnWaitConfirm === cdnWait) {
								me.confirm();
							}
						});
						return STARTED;
					}
					if (cdnMode === 'error') {
						showCdnError(me, me.file, 'CDN_INIT_FAILED', me.cdn.error);
						return REFUSED;
					}
					if (cdnMode === 'on') {
						return me._deliverViaCdn();
					}
				}
				const failDownload = function() {
					me.isDownloading = false;
					alert(me.lang.translate('DOWNLOAD_FAILED'));
				};
			  	me.isDownloading = true;
				const file = me.file;
				const folderId = me.selectedFolderId;
				me.api.get('file/' + file.id + '/downloads/0', function(o) {
					if (!hasDownloadURL(o)) {
						failDownload();
						return;
					}
					var downloadURL = o[0].downloadURL;
					if (me.config.permanentURL && (me.isValidFileType(file))){
						downloadURL += '&permalink=true';
						var xhr = new XMLHttpRequest();
						xhr.open('GET', downloadURL);
						xhr.onerror = failDownload;
						xhr.onload = function() {
							me.isDownloading = false;
							if (xhr.readyState === 4) {
								if(xhr.status === 200 || xhr.status === 201) {
									try {
										var o = JSON.parse(xhr.responseText);
										me._deliver(file, me._buildFileResult(file, folderId, o.url));
									} catch(e) {
										alert(me.lang.translate('DOWNLOAD_FAILED'));
									}
								} else {
									alert(me.lang.translate('DOWNLOAD_FAILED'));
								}
							}
						}
						xhr.send();
					} else {
						setTimeout(function() {
							me.isDownloading = false;
							me._deliver(file, me._buildFileResult(file, folderId, downloadURL));
						}, 5);
					}
				}, failDownload);
				return STARTED;
			} else {
				if(me.movieviewVisible) {
					return me.movieview.confirm(me);
				} else {
					if(me.config.downloadFormat === 'stream') {
					  if(me.isDownloading)
						return BUSY;
					  me.isDownloading = true;
  					  setTimeout(function() {
						me.isDownloading = false;
						me.config.success({
							id:me.file.id, 
							mediaId:me.file.mediaId, 
							filename:me.file.filename, 
							basetype:me.file.type.type, 
							filetype:me.file.type.extension,
							folderId: me.selectedFolderId,
							// Extra metadata:
							additionalInfo: me.file.additionalInfo,
							customFields: me.file.customFields,
							description: me.file.description,
							instructions: me.file.instructions,
							keywords: me.file.keywords,
							...assetFields(me.file)
						});}, 5);
					  return STARTED;
					}
					return NOTHING;
				}
			}
		}
		return NOTHING;
	}

	/**
	 * @public
	 * confirm(), answering true when delivery started and false otherwise.
	 */
	clickDone() {
		return this.confirm() === STARTED;
	}

	/**
	 * @public
	 * True from when confirm() answers 'started' (also while it waits for the CDN check) until the file is delivered
	 * or the download fails; after the user goes back or picks another file, until the pending request ends.
	 * Not isDownloading(): integrations read the isDownloading field, which would hide a method of that name.
	 */
	isDownloadInProgress() {
		return this.isDownloading === true;
	}


	/**
	 * @private
	 * File object for non-image files / downloadFormat 'original'.
	 * @param {object} file the file the user chose, taken before any request
	 * @param {number} folderId the folder selected when the user chose it
	 * @param {string} url the delivered URL
	 */
	_buildFileResult(file, folderId, url) {
		const me = this;
		// Same property order as the cropper's file object (and the Asset Migration Service's)
		return {
			id: file.id,
			mediaId: file.mediaId,
			folderId: folderId,
			url: url,
			name: file.name,
			filename: file.filename,
			basetype: file.type.type,
			filetype: file.type.extension,
			width: file.width,
			height: file.height,
			additionalInfo: file.additionalInfo,
			customFields: file.customFields,
			description: file.description,
			photographer: file.photographer,
			instructions: file.instructions,
			keywords: file.keywords,
			altText: me.config.autosetAltText !== false ? file.alttext : "",
			...assetFields(file)
		};
	}

	/**
	 * @private
	 * Hands the file object to the integration. An SVG is cleaned first, see services/svgcleaning.
	 * @param {object} file the file the user chose, taken before any request: me.file may have changed since
	 */
	_deliver(file, fileResult) {
		const me = this;
		if (isSvg(file)) {
			me.isDownloading = true;
			addCleanedSvg(me, file, fileResult).then(function(result) {
				me.isDownloading = false;
				me.config.success(result);
			}, function(err) {
				me.isDownloading = false;
				showSvgCleaningError(me, file, err);
			});
			return;
		}
		me.config.success(fileResult);
	}

	/**
	 * @private
	 * CDN delivery for non-image files / downloadFormat 'original' (no transform parameters).
	 * Replaces downloads/0 and the permanentURL request - a temporary URL is never delivered.
	 */
	_deliverViaCdn() {
		const me = this;
		if (!isCdnSupported(me.file)) {
			showCdnError(me, me.file, 'CDN_FILETYPE_NOT_SUPPORTED', { typeId: me.file.type?.id, extension: me.file.type?.extension });
			return REFUSED;
		}
		if (isDownloadDenied(me)) {
			alert(me.lang.translate('CROPPER_PERMISSION_DENIED'));
			return REFUSED;
		}
		me.isDownloading = true;
		const file = me.file;
		const folderId = me.selectedFolderId;
		publish(me, file, {}).then(function(result) {
			me.isDownloading = false;
			const fileResult = withCdn(me._buildFileResult(file, folderId, result.url), result.cdn);
			me._deliver(file, fileResult);
		}, function(err) {
			me.isDownloading = false;
			showCdnError(me, file, 'CDN_CREATE_FAILED', err);
		});
		return STARTED;
	}

	/**
	 * Checks whether a given file has a valid type based on its category, extension, or ID.
	 *
	 * A file is considered valid if:
	 * - Its type is `"image"`, or
	 * - Its extension is one of `ttf`, `otf`, `woff`, `woff2`, or `eof`
	 * - Its type ID is in the list `[201, 230]`.
	 *
	 * @param {{ type: { type: string, extension: string, id: number } }} file
	 *   The file object to validate. Must include a `type` object with `type`, `extension`, and `id` properties.
	 * @returns {boolean} `true` if the file type is valid, otherwise `false`.
	 */
	isValidFileType(file) {
		if(file.type.type == 'image') {
			return true;
		}

		// The type is 'file' but we use extention to be extra percise
		if(file.type.extension == 'ttf' || file.type.extension == 'otf' || file.type.extension == 'woff' || file.type.extension == 'woff2' || file.type.extension == 'eof') {
			return true;
		}

		const allowedIds = [201/*pdf*/, 230/*svg*/];
		if(allowedIds.includes(file.type.id)) {
			return true;
		}
		return false;
	}

	/**
	 * @private
	 */
	_setupResponsiveUI() {
		const me = this;

		me.responsiveMenu = document.createElement('div');
		me.responsiveMenu.className = 'mf_responsiveMenu';
		me.item.appendChild(me.responsiveMenu);

		//set default view to folders
		me.item.dataset.activeView = "folders";
		
		var button1 = document.createElement('button');
		button1.type = 'button';
		button1.innerText = me.lang.translate('FOLDERS');
		button1.onclick = function(e){
			e.preventDefault();
			me.item.dataset.activeView = "folders";
		};
		me.responsiveMenu.appendChild(button1);

		var button2 = document.createElement('button');
		button2.type = 'button';
		button2.innerText = me.lang.translate('FILES');
		button2.onclick = function(e){
			e.preventDefault();
			me.item.dataset.activeView = "files";
		};
		me.responsiveMenu.appendChild(button2);

		var button3 = document.createElement('button');
		button3.type = 'button';
		button3.innerText = me.lang.translate('FILE_INFO');
		button3.onclick = function(e){
			e.preventDefault();
			me.item.dataset.activeView = "file";
		};
		me.responsiveMenu.appendChild(button3);

		updateContainerSize();
		window.addEventListener('resize', updateContainerSize);

		if ('IntersectionObserver' in window ||
		'IntersectionObserverEntry' in window ||
		'intersectionRatio' in window.IntersectionObserverEntry.prototype) {
			new IntersectionObserver((entries, observer) => {
				entries.forEach(entry => {
				if(entry.intersectionRatio > 0) {
					updateContainerSize();
				}
				});
			}).observe(me.item);
		}
		
		function updateContainerSize(){
			if(me.item.offsetWidth < 990){
				me.responsiveMenu.style.display = "flex";
				me.item.classList.add("mf_container_small");
			} else{
				me.responsiveMenu.style.display = "none";
				me.item.classList.remove("mf_container_small");
			}
		};
	}
	
	
    /**
	 * Displays a video file in the movie view when selected by ID or current file.
	 *
	 * @param {*} idImage Optional video file identifier
	 */
	selectVideo(idImage) {
        if(idImage === undefined) {
            if (this.file && this.file.type && this.file.type.type === 'video') {
                movieview.showMovieView(this);
                return;
            }
            console.error('Error: Failed to get video. No video file selected');
            return;
        }
		const url = `/file/${idImage}?fields=all`;
		this.api.get(url, (result) => {
			if(!result && result.length !== 1){
				console.error('Error: Failed to get video');
				return;
			}
			const files = fileview.filterFiles(me, result);
			if (files.length !== 1) {
				console.error('Error: Bad video response');
				return;
			}
            this.file = files[0];
			if (!this.file.type && this.file.type.type !== 'video') {
				console.error('Error: File is not a video');
				return;
			}
            movieview.showMovieView(this);
		}, (error) => {
            console.error('Error: Failed to get video', error);
            return;
        });
    }
}

if (typeof window !== 'undefined') {
	window.FileSelector = FileSelector;
}