/* Mediaflow File Selector */

import Cropper from 'cropperjs';
import { getCdnMode, isCdnSupported, isDownloadDenied, showCdnError, buildImageParams, fileTypeFor, publish } from '../services/cdn';
import { assetFields, withCdn, isCropped } from '../helpers/fileresult';
import { addCleanedSvg, showSvgCleaningError, translateSvgCleaning } from '../services/svgcleaning';
import { isGif, isSvg } from '../helpers/filetype';
import { STARTED, REFUSED, BUSY } from '../helpers/confirmoutcome';
import { hasDownloadURL } from '../helpers/downloadreply';

export default {
  me:{},
  init: function(me, backClickCallback) {
    this.me = me;
    me.isDownloading = false;
    me.cropperviewVisible = false;
    me.cropperview = this;
    me.backClickCallback = backClickCallback;
    me.lastEntered = {direction:'w', w:800, h:600};
    me.formats = [];
    
    if(me.config.downloadFormat === 'fixed' || me.config.downloadFormat === 'both') {
      for(let i=0; i<me.config.downloadFormats.length; i++) {
        me.formats.push(me.config.downloadFormats[i]);
      }
    }

    if(me.config.downloadFormat === 'mediaflow' || me.config.downloadFormat === 'both') {
      me.api.get('formats?fields=id,name,suffix,filetype,width,height,keepRatio', 
        function(o){me.formats = me.formats.concat(o);}, 
        function(o){console.error('Error: Failed to get formats data');}
      );
    }else if(me.config.downloadFormat === 'original') {
      me.formats = [{id:0, name:'Original', width:-1, height:-1, format:'', dpi:0}];
    }else if(me.config.downloadFormat === 'stream') {
      me.formats = [{id:0, name:'Stream', width:0, height:0, format:'', dpi:0}];
    }
  },
  hideCropper: function(me) {
    // A Cropper left alive keeps its window resize listener and writes into the next file's view.
    me.cropper?.destroy();
    me.cropper = undefined;
    me.cropperArea.style.display = 'none';
    me.cropperArea.innerHTML = '';
    me.cropperviewVisible = false;
    me.cropperviewSession = undefined;
  },
  showCropper: function(me) {
    me.cropperviewSession = {};
    // We can disable the cropper alltogether if the defaults object "demands" it.
    // Used when we are not going to crop - but just, for example, reduce the size of an image.
    const disableCropper = me.config?.defaults?.disableCropper ?? false;
    const isSvgFile = isSvg(me.file);
    const deliversOriginal = isGif(me.file);
    const hideLeftPaneCropperFileData = me.config.hideLeftPaneCropperFileData === true;
    // Hide "Use entire image", "Own format" and "Crop freely" - only predefined formats can be chosen.
    // Ignored when there are no predefined formats, so the list is never empty.
    const hideFreeFormats = me.config.hideFreeFormats === true && me.formats.length > 0;

    /* cropperpreviewbox */
    var div1 = document.createElement('div');
    div1.style.position = 'absolute';
    div1.style.inset = "0 0 0 420px";
    div1.className = 'mf-cropper-box';

    var imgwrapper = document.createElement('div');
    imgwrapper.id = "mfCropperBoxWrapper"
    imgwrapper.style.position = 'absolute';
    var img = document.createElement('img');
    img.src = me.file.mediumPreview;
    img.style.display = 'block';
    img.style.maxWidth = '100%';
    imgwrapper.appendChild(img);
    div1.appendChild(imgwrapper);

    me.cropperWarning = document.createElement('div');
    me.cropperWarning.style.position = 'absolute';
    me.cropperWarning.style.top = '0';
    me.cropperWarning.style.minHeight = '24px';
    me.cropperWarning.style.left = '0';
    me.cropperWarning.style.right = '0';
    me.cropperWarning.style.display = 'none';
    me.cropperWarning.className = 'mf-warn';
    div1.appendChild(me.cropperWarning);
    
    me.cropperArea.appendChild(div1);
    
    /* left panel */
    var div2 = document.createElement('div');
    div2.style.position = 'absolute';
    div2.style.left = '0';
    div2.style.width = '400px';
    div2.style.top = '0';
    div2.style.bottom = '0';
    div2.className = 'mf-leftpane-box';

    me.config.debugMode && addToggleButton(div2, me);

    var div3 = document.createElement('div');
    div3.style.left = '0';
    div3.style.width = '400px';
    div3.style.top = '0';
    div3.style.padding = '16px 0';
    div3.className = 'mf-leftpane-topbox';
    var divbtn = document.createElement('button');
    divbtn.type = 'button';
    divbtn.innerHTML = '<svg slot="prefix" xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="currentColor" class="bi bi-chevron-left" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M11.354 1.646a.5.5 0 0 1 0 .708L5.707 8l5.647 5.646a.5.5 0 0 1-.708.708l-6-6a.5.5 0 0 1 0-.708l6-6a.5.5 0 0 1 .708 0z"></path></svg>'+me.lang.translate('CROPPER_OTHER_FILE');
    divbtn.className = 'mf-backlink';
    divbtn.addEventListener('click', function(e) {
      e.preventDefault();
      me.backClickCallback(me);
    }, false);
    div3.appendChild(divbtn);
    div2.appendChild(div3);

    var tbl = document.createElement('table');
    tbl.className = "mf-cropperview-image";

    // If we want to hide all fields. Button "done" button still visible.
    if(hideLeftPaneCropperFileData) {
      tbl.style.display='none';
    }

    var trn = document.createElement('tr');
    if(me.config.allowSelectFormat === false || isSvgFile){
      trn.style.display='none';
    }
    trn.hidden = deliversOriginal;
    var tdn = document.createElement('td');
    tdn.innerText = me.lang.translate('CROPPER_IMAGESIZE');
    tdn.className = 'mf-hdr';
    trn.appendChild(tdn);
    tdn = document.createElement('td');
    me.formatSelector = document.createElement('select');

    // #region Formats
    // Special setting (config.defaults{}) to shrink an image to "fit" some html container's width/height (if image is larger)
    // Shrinking the image makes the file size smaller - :-)
    if ([-100, -101].includes(me.config?.defaults?.format)) {
      // Add to formatSelector
      me.formatSelector.innerHTML += `<option value="${me.config.defaults.format}" data-id="${me.config.defaults.format}">${me.config.defaults.format === -100 ? "COVER" : "CONTAIN"}</option>`;
    }
    // Keeping the image original size (file.width and file.height)
    else if ([-102].includes(me.config?.defaults?.format)) {
      // Add to formatSelector
      me.formatSelector.innerHTML += `<option value="${me.config.defaults.format}" data-id="${me.config.defaults.format}">NONE (org. size)</option>`;
    }

    if(!hideFreeFormats) {
      me.formatSelector.innerHTML += `<option value="-3" data-id="-3">${me.lang.translate('CROPPER_USE_ENTIRE_IMAGE')}</option>`;
      me.formatSelector.innerHTML += `<option value="-2" data-id="-2">${me.lang.translate('CROPPER_USE_OWN_FORMAT')}</option>`;
      me.formatSelector.innerHTML += `<option value="-1" data-id="-1">${me.lang.translate('CROPPER_CROP_FREELY')}</option>`;
    }

    if(me.formats.length > 0) {
      // The header is only a separator from the free formats above
      if(!hideFreeFormats) {
        me.formatSelector.innerHTML += `<option value="-4">---${me.lang.translate('CROPPER_PREDEFINED_FORMATS')}---</option>`;
      }
      for(let i = 0; i < me.formats.length; i++) {
        me.formatSelector.innerHTML += `<option value="${i}" data-id="${me.formats[i].id}">${me.formats[i].name}</option>`;
      }
    }
    me.formatSelector.addEventListener('change', function(e) {
      me.cropperview.changeFormat(e, me);
    }, false);
    tdn.appendChild(me.formatSelector);
    trn.appendChild(tdn);
    tbl.appendChild(trn);
    // #endregion

    // #region Width
    me.widthInputRow = document.createElement('tr');
    tdn = document.createElement('td');
    tdn.innerText =  me.lang.translate('CROPPER_WIDTH');
    tdn.className = 'mf-hdr';
    me.widthInputRow.appendChild(tdn);
    tdn = document.createElement('td');
    me.widthInput = document.createElement('input');
    me.widthInput.setAttribute('type', 'number');
    me.widthInput.setAttribute('min', '1');
    me.widthInput.className = 'mf-sizeinput';
    me.widthInput.title = me.lang.translate('CROPPER_WIDTH_TITLE');
    me.widthInput.addEventListener('input', function(o) { me.cropperview.updateInput(me, 'w');}, false);
    tdn.appendChild(me.widthInput);
    var spann = document.createElement('span');
    spann.className = 'mf-pxspan';
    spann.innerText = 'px';
    tdn.appendChild(spann);
    me.widthInputRow.appendChild(tdn);
    if(me.formats.length > 0 || isSvgFile)
      me.widthInputRow.style.display = 'none';
    me.widthInputRow.hidden = deliversOriginal;
    tbl.appendChild(me.widthInputRow);
    // #endregion
    
    // #region Height
    me.heightInputRow = document.createElement('tr');
    tdn = document.createElement('td');
    tdn.innerText = me.lang.translate('CROPPER_HEIGHT');
    tdn.className = 'mf-hdr';
    me.heightInputRow.appendChild(tdn);
    tdn = document.createElement('td');
    me.heightInput = document.createElement('input');
    me.heightInput.setAttribute('type', 'number');
    me.heightInput.setAttribute('min', '1');
    me.heightInput.className = 'mf-sizeinput';
    me.heightInput.title = me.lang.translate('CROPPER_HEIGHT_TITLE');
    me.heightInput.addEventListener('input', function(o) { me.cropperview.updateInput(me, 'h');}, false);
    tdn.appendChild(me.heightInput);
    spann = document.createElement('span');
    spann.className = 'mf-pxspan';
    spann.innerText = 'px';
    tdn.appendChild(spann);
    me.heightInputRow.appendChild(tdn);
    if(me.formats.length > 0 || isSvgFile)
      me.heightInputRow.style.display = 'none';
    me.heightInputRow.hidden = deliversOriginal;
    tbl.appendChild(me.heightInputRow);
    // #endregion

    trn = document.createElement('tr');
    if(me.config?.setFilename === false){
      trn.style.display='none';
    }
    tdn = document.createElement('td');
    tdn.innerText =  me.lang.translate('CROPPER_FILE_NAME');
    tdn.className = 'mf-hdr';
    trn.appendChild(tdn);
    tdn = document.createElement('td');
    me.filenameInput = document.createElement('input');
    me.filenameInput.className = 'mf-txt-input';
    me.filenameInput.value = me.file.name;
    me.filenameInput.title = me.lang.translate('CROPPER_FILE_NAME_TITLE');
    tdn.appendChild(me.filenameInput);
    trn.appendChild(tdn);
    tbl.appendChild(trn);

    // #region Alt text
    trn = document.createElement('tr');
    if(me.config?.setAltText === false){
      trn.style.display='none';
    }
    tdn = document.createElement('td');
    tdn.innerHTML = me.lang.translate('CROPPER_ALT') + (me.config.forceAltText ? '<span style="color: #D71D43;">&nbsp;*</span>' : '');
    tdn.className = 'mf-hdr';
    tdn.setAttribute('valign', 'top');
    trn.appendChild(tdn);
    tdn = document.createElement('td');
    tdn.className = "mf-td-alt-text";
    me.altInput = document.createElement('textarea');
    if(me.config?.forceAltText){
      me.altInput.setAttribute("required", "");
    }
    me.altInput.className = 'mf-txtarea-input';
    if(typeof(me.config.customAltText)==='string'){
      me.altInput.value = me.config.customAltText;
    }
    else if(me.config.autosetAltText !== false){
        me.altInput.value = me.file.alttext;
    }
    me.altInput.title = me.lang.translate('CROPPER_ALT_TITLE');
    me.altInput.style.resize ='none';
    tdn.appendChild(me.altInput);
    trn.appendChild(tdn);
    tbl.appendChild(trn);
    // #endregion

    // #region Alt text - AI
    if((me.file?.aiAltTextCanBeUsed ?? false) && me.config.aiAltTextDisabled !== true){
      let aiAltText = document.createElement("span");
      aiAltText.title = me.lang.translate("CROPPER_AI_ALT_TEXT");
      aiAltText.className = 'mf-ai-alt';
      aiAltText.addEventListener("click", () => toggleAiAltTextSelector());
      aiAltText.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" class="bi bi-stars" viewBox="0 0 16 16">
                              <path d="M7.657 6.247c.11-.33.576-.33.686 0l.645 1.937a2.89 2.89 0 0 0 1.829 1.828l1.936.645c.33.11.33.576 0 .686l-1.937.645a2.89 2.89 0 0 0-1.828 1.829l-.645 1.936a.361.361 0 0 1-.686 0l-.645-1.937a2.89 2.89 0 0 0-1.828-1.828l-1.937-.645a.361.361 0 0 1 0-.686l1.937-.645a2.89 2.89 0 0 0 1.828-1.828l.645-1.937zM3.794 1.148a.217.217 0 0 1 .412 0l.387 1.162c.173.518.579.924 1.097 1.097l1.162.387a.217.217 0 0 1 0 .412l-1.162.387A1.734 1.734 0 0 0 4.593 5.69l-.387 1.162a.217.217 0 0 1-.412 0L3.407 5.69A1.734 1.734 0 0 0 2.31 4.593l-1.162-.387a.217.217 0 0 1 0-.412l1.162-.387A1.734 1.734 0 0 0 3.407 2.31l.387-1.162zM10.863.099a.145.145 0 0 1 .274 0l.258.774c.115.346.386.617.732.732l.774.258a.145.145 0 0 1 0 .274l-.774.258a1.156 1.156 0 0 0-.732.732l-.258.774a.145.145 0 0 1-.274 0l-.258-.774a1.156 1.156 0 0 0-.732-.732L9.1 2.137a.145.145 0 0 1 0-.274l.774-.258c.346-.115.617-.386.732-.732L10.863.1z"></path>
                            </svg>`;
      tdn.setAttribute("data-ai-alt-txt", "");

      if (me.config.aiAltTextLanguageCode) {
        aiAltText.addEventListener("click", function() { me.cropperview.getAiAltText(me, me.config.aiAltTextLanguageCode); });
        tdn.appendChild(aiAltText);
      }
      else {
        tdn.appendChild(aiAltText);

        let aiAltTextLangSelector = document.createElement("div");
        aiAltTextLangSelector.className = 'mf-ai-alttext-selector';

        let langList = 
        [ { langName: me.lang.translate("ENGLISH_UK"), langCode: "en-GB" },
          { langName: me.lang.translate("ENGLISH_US"), langCode: "en-US" },
          { langName: me.lang.translate("FINNISH"), langCode: "fi-FI" },
          { langName: me.lang.translate("GERMAN"), langCode: "de-DE" },
          { langName: me.lang.translate("NORWEGIAN"), langCode: "nb-NO" },
          { langName: me.lang.translate("SWEDISH"), langCode: "sv-SE" },
          { langName: me.lang.translate("FRENCH"), langCode: "fr-FR" },
          { langName: me.lang.translate("ITALIAN"), langCode: "it-IT" }
        ]

        langList.sort((a, b) => a.langName.localeCompare(b.langName));

        langList.forEach((lang, index) => {
          const langButton = Object.assign(document.createElement("button"), {
            type: "button",
            innerText: lang.langName,
          });
          langButton.addEventListener("click", (e) => me.cropperview.getAiAltText(me, lang.langCode));
          aiAltTextLangSelector.appendChild(langButton);
        })
        tdn.appendChild(aiAltTextLangSelector);

      }
    }
    // #endregion

    // #region Description
    trn = document.createElement('tr');
    if(me.config.setDescription !== true){
      trn.style.display='none';
    }
    tdn = document.createElement('td');
    tdn.innerHTML = me.lang.translate('FILE_INFO_DESC');
    tdn.className = 'mf-hdr';
    tdn.style.paddingTop = '10px';
    tdn.setAttribute('valign', 'top');
    trn.appendChild(tdn);
    tdn = document.createElement('td');
    me.fileDescription = document.createElement('textarea');
    me.fileDescription.className = 'mf-txtarea-input';
    if(me.config.autosetDescription === true){
        me.fileDescription.value = me.file.description;
    }
    me.fileDescription.title = me.lang.translate('FILE_INFO_DESC');
    me.fileDescription.style.resize ='none';
    tdn.appendChild(me.fileDescription);
    trn.appendChild(tdn);
    tbl.appendChild(trn);

    div2.appendChild(tbl);
    // #endregion

    // #region Link
    if (me.config.useNavigationLink === true) {
      const linkTR = document.createElement('tr');
      const td_link_header = Object.assign(document.createElement("td"),
        {
          className: "mf-hdr",
          innerHTML: me.lang.translate('CROPPER_NAVIGATION_LINK'),
        });
      linkTR.appendChild(td_link_header);

      // input
      const td_link_input = document.createElement("td")
      me.navigationLink = Object.assign(document.createElement('input'), {
        type: 'text',
        className: 'mf-txt-input',
        title: me.lang.translate('CROPPER_NAVIGATION_LINK_TITLE'),
        onblur: (e) => this.validateURL(e.target),
        onclick: (e) => this.resetValidateURL(e.target),
      });      

      // description
      const navDesc = Object.assign(document.createElement('div'), {
        innerHTML: me.lang.translate('CROPPER_NAVIGATION_LINK_DESCRIPTION'), 
        style: "font-size:.75rem; white-space:pre-line; " 
      });

      // checkbox
      const navLabel = Object.assign(document.createElement('label'), 
      { 
        innerHTML: me.lang.translate('CROPPER_NAVIGATION_LINK_TARGET'), 
        style: "display: flex; align-items: center; gap: 4px; font-size:.75rem; margin-top: 4px;" 
      });      
      me.navigationLinkTarget = Object.assign(document.createElement('input'),
      {
        type: 'checkbox',
      });
      navLabel.insertBefore(me.navigationLinkTarget, navLabel.firstChild);

      td_link_input.appendChild(me.navigationLink);
      td_link_input.appendChild(navDesc);
      td_link_input.appendChild(navLabel);
      linkTR.appendChild(td_link_input);
      tbl.appendChild(linkTR);
    }
    // #endregion

    /* insert button  */
    if(me.config.showDoneButton !== false) {
      var divBtn = document.createElement('div');
      divBtn.className = 'mf-btn';
      divBtn.id = 'mf-btn-done';
      divBtn.innerText = me.lang.translate('USE_THIS_FILE');
      divBtn.addEventListener('click', function(e) { me.cropperview.clickDone(me);}, false);
      div2.appendChild(divBtn);    
    }
    me.cropperArea.appendChild(div2);

    me.cropperArea.style.display = 'block';

    setCropperSizeAndPosition();

    let aspectRatio = 16/9;
    let handleKeepRatioFormat = false; // Used if we have a "keepRatio" format

    if(me.formats.length > 0) {
      me.formatSelector.value = '0'; // The first predefined format (from MF, config.downloadFormats or downloadFormat = "original").
      me.selectedFormat = me.formats[0].id;
      // -1 for width and height means "use original size"
      if(me.formats[0].width === -1 && me.formats[0].height === -1) {
        me.lastEntered.w = me.file.width; // set width to original image width
        me.lastEntered.h = me.file.height; // set height to original image height
        aspectRatio = me.lastEntered.w / me.lastEntered.h;
      } // "Keep Ratio"? 
      else if(this.isKeepRatioFormatSelected(me.formats[0])) {
        handleKeepRatioFormat = true;
      } else {
        aspectRatio = me.formats[0].width / me.formats[0].height;
        me.lastEntered.w = me.formats[0].width;
        me.lastEntered.h = me.formats[0].height;
        me.lastEntered.direction = 'w';
      }
    } else {
      me.formatSelector.selectedIndex = 1;
      aspectRatio = (me.file.width / me.file.height);
      me.lastEntered.w = 800;
      me.lastEntered.h = Math.round(800 / aspectRatio);
      me.lastEntered.direction = 'w';
    }

    // "config.defaults" - special case where width and height are dictated by this config's settings.
    let usingDefaultsFormat = false;
    if(me.config?.defaults?.width != undefined && me.config?.defaults?.height != undefined) {
      usingDefaultsFormat = true;

      me.lastEntered.w = me.config.defaults.width;
      me.lastEntered.h = me.config.defaults.height;
      me.lastEntered.direction = 'w';
      aspectRatio = me.lastEntered.w / me.lastEntered.h

      me.widthInput.value = me.lastEntered.w;
      me.heightInput.value = me.lastEntered.h;
    }

    if (disableCropper) {
      usingDefaultsFormat && setDefaultFormat();
      me.cropperview.changeFormat(null, me);
    }

    if(disableCropper !== true && !isSvgFile){
      me.cropper = new Cropper(img, {
        aspectRatio: aspectRatio,
        autoCrop: !deliversOriginal,
        dragMode: deliversOriginal ? 'none' : 'crop',
        autoCropArea: 1,
        zoomable: false,
        movable: false,
        crop: function(event) {
          // Fix for when event.detail.height and/or event.detail.width = Infinity | NaN
          if((event.detail.width === Infinity || event.detail.height === Infinity) ||
            (isNaN(event.detail.width) || isNaN(event.detail.height))) {
            return;
          }

          if(me.lastEntered.direction === 'w') {
            me.widthInput.value = me.lastEntered.w;
            me.heightInput.value = Math.round(me.lastEntered.w * (event.detail.height / event.detail.width));
          } else {
            me.widthInput.value = Math.round(me.lastEntered.h * (event.detail.width / event.detail.height));
            me.heightInput.value = me.lastEntered.h;
          }
          me.cropperview.checkCropSize(me, Math.round(event.detail.width), Math.round(event.detail.height));
        },
        ready: function (event) {
          handleKeepRatioFormat && me.cropperview?.handleKeepRatioFormat(me, me.formats[0]); // If we have a "keepRatio" format selected
          var idata = me.cropper.getImageData();
          if (Math.abs(idata.naturalWidth / idata.naturalHeight - aspectRatio) < 0.01) {
           var contData = me.cropper.getContainerData();
           me.cropper.setCropBoxData({ left: 0, top: 0, height: contData.height, width: contData.width });
          }
          // If we use defaults format, we may need to recalculate the cropper box
          usingDefaultsFormat && setDefaultFormat();
          if(typeof(me.config.events)==='function') {
            me.config.events('cropperViewReady', me);
          }
        }
      });
    }
    me.cropperviewVisible = true;
    if(isSvgFile){
      if(typeof(me.config.events)==='function') {
        me.config.events('cropperViewReady', me);
      }
    }

    function setDefaultFormat(){
      // set default format
      if(me.config?.defaults?.format != undefined) {
        const defaultOption = me.formatSelector.querySelector('option[value="'+me.config.defaults.format+'"]');
        if(!defaultOption) {
          return; // e.g. a free format while hideFreeFormats is on - keep the first predefined format
        }
        me.formatSelector.selectedIndex = defaultOption.index;
        me.selectedFormat = me.config.defaults.format;

        // Call changeFormat for this special case
        me.cropperview.changeFormat(null, me);
      }
    }

    function setCropperSizeAndPosition() {
      const clientWidth = div1.clientWidth;
      const clientHeight = div1.clientHeight;
      const minTopMargin = 30;
      const minLeftMargin = 10;
      const w = me.file.width;
      const h = me.file.height;
      var ww, hh, maxw = 700, maxh = 700;

      if (clientWidth < maxw) {
        maxw = clientWidth - (minLeftMargin * 2); // Room for top/bottom"margin"
      }
      if (clientHeight < maxh) {
        maxh = clientHeight - (minTopMargin * 2); // Room for left/right "margin"
      }
      
      ww = maxw;
      hh = Math.round(maxw * h / w);
      if (ww > maxw || hh > maxh) {
        hh = maxh;
        ww = Math.round(maxh * w / h);
      }
      const topMargin = Math.max(Math.round((clientHeight - hh) / 2), minTopMargin);
      imgwrapper.style.top = `${topMargin}px`;
      const leftMargin = Math.max(Math.round((clientWidth - ww) / 2), minLeftMargin);
      imgwrapper.style.left = `${leftMargin}px`;
      imgwrapper.style.width = `${ww}px`;
      imgwrapper.style.height = `${hh}px`;
    }

    function toggleAiAltTextSelector() {
      const rootElement = me.config.rootElement || document;
      const aiAltText = rootElement.querySelector(".mf-ai-alt");
      aiAltText.classList.toggle("mf-ai-alt-open");
      me.cropperArea.removeEventListener("click", hideAiAltTextSelector);
      window.setTimeout(() => me.cropperArea.addEventListener("click", hideAiAltTextSelector), 200);
    }

    function hideAiAltTextSelector() {
      const rootElement = me.config.rootElement || document;
      const aiAltText = rootElement.querySelector(".mf-ai-alt");
      aiAltText.classList.remove("mf-ai-alt-open");
      me.cropperArea.removeEventListener("click", hideAiAltTextSelector);
    }

    // In this scenario we want to "click" on "Use this file" via code
    if(disableCropper && [-100, -101, -102].includes(Number.parseInt(me.selectedFormat))){
      me.cropperview.clickDone(me);
    }

    function addToggleButton(container, me) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-toggle-details-debug';
      Object.assign(btn.style, {
        position: 'absolute',
        width: '10px',
        height: '10px',
        left: '0',
        bottom: '0',
        border: '0',
        background: 'transparent'
     });

      btn.addEventListener('click', function (e) {
        e.preventDefault();
        const widthRow = me.widthInputRow;
        const heightRow = me.heightInputRow;
        if (!heightRow || !widthRow) return;
        heightRow.style.display = (heightRow.style.display === 'none') ? '' : 'none';
        widthRow.style.display = (widthRow.style.display === 'none') ? '' : 'none';
      }, false);

      container.appendChild(btn);
    }
  },
  checkCropSize: function(me, w, h) {
    var ww = 700;
    if(me.file.width < me.file.height) {
      ww = Math.round(700 * (me.file.width / me.file.height));
    }
    var checkW =  Math.round(me.lastEntered.w/(w/ww));
    if(checkW > me.file.width) {
      var procenten = Math.round(100*((checkW/me.file.width)-1));
      
      me.cropperWarning.innerText = "";
      me.cropperWarning.style.display = '';
      if(procenten>100){
        me.cropperWarning.innerText = me.lang.translateWithParams('CROPPER_UPSCALE', [procenten]);
      }
      else if(procenten > 0){
        me.cropperWarning.innerText = me.lang.translateWithParams('CROPPER_UPSCALE_WARN', [procenten]);
      }
      else{
        me.cropperWarning.style.display = 'none';
      }
    } else {
      me.cropperWarning.style.display = 'none';
    }
  },
  updateInput: function(me, direction) {
    var value, cropperData;
    var selIdx = parseInt(me.formatSelector[me.formatSelector.selectedIndex].value, 10);

    if(direction === 'w') {
      value = parseInt(me.widthInput.value, 10);
      if(value<=0)
        return;
      if(selIdx === -1 || selIdx === -3) { // beskär fritt || använd hela bilden
        cropperData = me.cropper.getData();
        me.lastEntered.w = value;
        me.heightInput.value = Math.round(value * (cropperData.height / cropperData.width));
      }
      if(selIdx === -2) { // ange eget format
        me.lastEntered.w = value;
        me.cropper.setAspectRatio(me.lastEntered.w / me.lastEntered.h);
      }
    } else {
      value = parseInt(me.heightInput.value, 10);
      if(value<=0)
        return;
      if(selIdx === -1 || selIdx === -3) { // beskär fritt || använd hela bilden
        cropperData = me.cropper.getData();
        me.lastEntered.h = value;
        me.widthInput.value = Math.round(value * (cropperData.width / cropperData.height));
      }    
      if(selIdx === -2) { // ange eget format
        me.lastEntered.h = value;
        me.cropper.setAspectRatio(me.lastEntered.w / me.lastEntered.h);
      }
    }
    me.lastEntered.direction = direction;
  },
  changeFormat: function(e, me) {
    if (isSvg(me.file)) {
      return;
    }
    me.cropper?.enable(); // In case it was disabled due to "keepRatio" format
    var selOpt = me.formatSelector[me.formatSelector.selectedIndex];
    var selectedFormatValue = parseInt(selOpt.value, 10);
    me.selectedFormat = selOpt.dataset.id;

    if(selectedFormatValue === -4) { // rubriken - välj första i listan
      me.formatSelector.value = '0';
      selectedFormatValue = 0;
    }
    if(selectedFormatValue >= 0) {
      // -1 in width and height means original size
      if (me.formats[selectedFormatValue].width === -1 && me.formats[selectedFormatValue].height === -1) {
        me.lastEntered.w = me.file.width; // set width to original image width
        me.lastEntered.h = me.file.height; // set height to original image height
        if (me.cropper) {
          var canvasData = me.cropper.getCanvasData();
          me.cropper.setAspectRatio(me.file.width / me.file.height);
          me.cropper.setCropBoxData({top:0, left:0, width:canvasData.width, height:canvasData.height});
        }
      }// "Keep Ratio"?
      else if(this.isKeepRatioFormatSelected(me.formats[selectedFormatValue])) {
        this.handleKeepRatioFormat(me, me.formats[selectedFormatValue]);
      } else {
        me.lastEntered.w = me.formats[selectedFormatValue].width;
        me.lastEntered.h = me.formats[selectedFormatValue].height;
        me.lastEntered.direction = 'w';
        me.cropper?.setAspectRatio(me.formats[selectedFormatValue].width / me.formats[selectedFormatValue].height);
      }

      me.widthInputRow.style.display = 'none';
      me.heightInputRow.style.display = 'none';
    } 
    else 
    {
      me.widthInputRow.style.display = '';
      me.heightInputRow.style.display = '';
      if (selectedFormatValue === -1) { // beskär fritt
        me.cropper?.setAspectRatio(NaN);

        if (me.config?.defaults?.format === -1 && me.cropper) {
          // (Very) special case when using defaults and format -1 ("Free crop")
          // As "setAspectRatio(NaN)" recalculates the cropper box, we need to do some math to match this.
          const canvasData = me.cropper.getCanvasData();
          // height/width
          const canvasHeightWidthRatio = canvasData.height / canvasData.width;
          const formatHeightWidthRation = me.config.defaults.height / me.config.defaults.width;

          // width/height
          const canvasWidthHeightRatio = canvasData.width / canvasData.height;
          const formatWidthHeightRation = me.config.defaults.width / me.config.defaults.height

          // NOTE: It does NOT work to set left and top at the same time as width and height to get this to work. Do not know why.
          if (canvasHeightWidthRatio > formatHeightWidthRation) {
            const ratio = (formatHeightWidthRation / canvasHeightWidthRatio);
            me.cropper.setCropBoxData({ width: canvasData.width, height: canvasData.height * ratio });
          }
          else if (canvasWidthHeightRatio > formatWidthHeightRation) {
            const ratio = (formatWidthHeightRation / canvasWidthHeightRatio);
            me.cropper.setCropBoxData({ width: canvasData.width * ratio, height: canvasData.height });
          }

          // Adjust cprop box position
          const cropBoxTop = canvasHeightWidthRatio > formatHeightWidthRation ?
            Math.floor((canvasData.height - (canvasData.width * formatHeightWidthRation)) / 2) : 0;

          const cropBoxLeft = canvasWidthHeightRatio > formatWidthHeightRation ?
            Math.floor(((canvasData.width - (canvasData.height * formatWidthHeightRation)) / 2)) : 0;

          me.cropper.setCropBoxData({ left: cropBoxLeft, top: cropBoxTop });
        }
      }
      else if (selectedFormatValue === -2) { // ange eget format
        me.cropper?.setAspectRatio(me.lastEntered.w / me.lastEntered.h);
      }
      if (selectedFormatValue === -3) { // hela bilden
        me.lastEntered.w = me.file.width; // set width to original image width
        me.lastEntered.h = me.file.height; // set height to original image height
        if (me.cropper) {
          var canvasData = me.cropper.getCanvasData();
          me.cropper.setAspectRatio(me.file.width / me.file.height);
          me.cropper.setCropBoxData({ width: canvasData.width, height: canvasData.height });
        }
      }
    }
    // No crop or ready event fills the size fields without a cropper.
    if (!me.cropper) {
      me.widthInput.value = me.lastEntered.w;
      me.heightInput.value = me.lastEntered.h;
    }
  },
  clickDone: function(me) {
    return this.confirm(me) === STARTED;
  },
  confirm: function(me) {
    var _this = this;
    const viewSession = me.cropperviewSession;

    if(me.isDownloading){
      return BUSY;
    }
    
    if (me.config.forceAltText === true && me.config.setAltText !== false && me.altInput.value.trim().length < 1) {
      // Spaces alone pass `required`; clearing them gets the browser's empty-field message.
      me.altInput.value = '';
      me.altInput.reportValidity();
      return REFUSED;
    }

    // CDN: decide before touching the UI. With CDN on, a temporary URL is never delivered.
    // downloadFormat 'stream' is never routed to the CDN (no resource, no file type check), except
    // for SVGs, which went through the CDN with 'stream' before they had an edit view.
    const cdnMode = me.config.downloadFormat === 'stream' && !isSvg(me.file) ? 'off' : getCdnMode(me);
    if (cdnMode === 'pending') {
      me.isDownloading = true;
      me.cdnReady.then(function() {
        me.isDownloading = false;
        if (me.cropperviewSession === viewSession) {
          _this.confirm(me);
        }
      });
      return STARTED;
    }
    if (cdnMode === 'error') {
      showCdnError(me, me.file, 'CDN_INIT_FAILED', me.cdn.error);
      return REFUSED;
    }
    if (cdnMode === 'on') {
      if (!isCdnSupported(me.file)) {
        showCdnError(me, me.file, 'CDN_FILETYPE_NOT_SUPPORTED', { typeId: me.file.type?.id, extension: me.file.type?.extension });
        return REFUSED;
      }
      // Replaces the 403 check previously done by downloads/{format}
      if (isDownloadDenied(me)) {
        alert(me.lang.translate('CROPPER_PERMISSION_DENIED'));
        return REFUSED;
      }
    }

    const delivery = _this.takeDelivery(me);
    _this.setDoneButtonWorking(me);
    me.isDownloading = true;

    if (cdnMode === 'on') {
      _this.doCdnDownload(me, delivery, viewSession);
      return STARTED;
    }

    var format = -1;
    if (isSvg(delivery.file) || isGif(delivery.file)) {
      format = 0;
    } else if (me.selectedFormat > 0) {
      format = me.selectedFormat;
    }

    me.api.get('file/' + delivery.file.id + '/downloads/'+format, _this.whileViewOpen(me, viewSession, function(o){
      _this.doDownload(me, o, delivery, viewSession);
    }),
    _this.whileViewOpen(me, viewSession, function(o) {
      if(o.indexOf('403') >= 0) {
        alert(me.lang.translate('CROPPER_PERMISSION_DENIED'));
      } else {
        alert(me.lang.translate('CROPPER_DOWNLOAD_FAILED'));
      }
      me.isDownloading = false;
      _this.resetDoneButton(me);
    }));
    return STARTED;
  },

  // A response for a view the user has left must not deliver, alert or change the next view's done button.
  whileViewOpen: function(me, viewSession, callback) {
    return function() {
      if (me.cropperviewSession !== viewSession) {
        me.isDownloading = false;
        return;
      }
      return callback.apply(this, arguments);
    };
  },

  getDoneButton: function(me) {
    if(me.config.showDoneButton === false) {
      return null;
    }
    // If rootElement is set, use it to find the button. This is necessary when using the file selector in a web component.
    return me.config.rootElement ? me.config.rootElement.querySelector('#mf-btn-done') : document.getElementById('mf-btn-done');
  },

  setDoneButtonWorking: function(me) {
    const btn = this.getDoneButton(me);
    if(!btn) {
      return;
    }
    btn.disabled = true;
    if(me.config.showDoneButtonWorkingFlow){
      btn.classList.add('working');
      btn.innerText = me.lang.translate('FILE_VIEW_FETCHING_DATA');
    }
    else{
      btn.classList.add('mf-btn-loading');
    }
  },

  // Make the done button usable again (after a failed download) so the user can retry
  resetDoneButton: function(me) {
    const btn = this.getDoneButton(me);
    if(!btn) {
      return;
    }
    btn.disabled = false;
    btn.classList.remove('working', 'working-done', 'mf-btn-loading');
    btn.innerText = me.lang.translate('USE_THIS_FILE');
  },

  // Show "all done" message to user
  showDoneButtonDone: function(me) {
    if(!me.config.showDoneButtonWorkingFlow){
      return;
    }
    const btn = this.getDoneButton(me);
    if(!btn) {
      return;
    }
    btn.classList.add('working-done');
    btn.classList.remove('working');
    btn.innerHTML = `<div><svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" fill="currentColor" class="bi bi-check-circle-fill" viewBox="0 0 16 16">
                    <path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0m-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06L6.97 11.03a.75.75 0 0 0 1.079-.02l3.992-4.99a.75.75 0 0 0-.01-1.05z"/>
                    </svg></div><div>${me.lang.translate('FILE_VIEW_FETCHING_DATA_DONE')}</div>`;
  },

  /**
   * Current crop/size selection, used by both the legacy download and the CDN flow.
   * legacyUrlParams are the parameters appended to the downloads/{format} URL.
   */
  getSelection: function(me) {
    let ww, hh, canvasData, cropperData;
    let urlParams = '';

    const selectedFormatValue = parseInt(me.formatSelector[me.formatSelector.selectedIndex].value, 10);
    const widthInput = me.widthInput.value;
    const heightInput = me.heightInput.value;

    // Renderings (crop/resize) cannot output GIF, so a GIF must be delivered as the original to keep its animation.
    if (isGif(me.file)) {
      return { selectedFormatValue: selectedFormatValue, width: me.file.width, height: me.file.height, legacyUrlParams: '&permalink=true', deliversOriginal: true, cropFormat: '0' };
    }
    if (isSvg(me.file)) {
      return {
        selectedFormatValue: undefined,
        width: me.file.width,
        height: me.file.height,
        canvasData: undefined,
        cropperData: undefined,
        legacyUrlParams: '&permalink=true',
        deliversOriginal: true,
        cropFormat: undefined
      };
    }

    if (selectedFormatValue >= -3) { // defaults + crop formats (from MF)
      // in the case where "downloadFormat": "original" - w/h is set to -1 => use original size
      if(me.config.downloadFormat === 'original'){
        ww = me.file.width;
        hh = me.file.height
      } // "KeepRatio"
      else if(this.isKeepRatioFormatSelected(me.formats[selectedFormatValue])) { // "Keep Ratio" format selected
        ww = widthInput;
        hh = heightInput;
      }
      else if (selectedFormatValue >= 0) { // crop formats defined in MF (or a 'fixed' format with id=0)
        ww = me.formats[selectedFormatValue].width;
        hh = me.formats[selectedFormatValue].height;
      }
      else if ([-1, -2, -3].includes(selectedFormatValue)) { // Default formats: -1: beskär fritt, -2: ange eget format, -3: använd hela bilden 
        ww = widthInput;
        hh = heightInput;
      }
      if (me.cropper) {
        canvasData = me.cropper.getCanvasData();
        cropperData = me.cropper.getData();
      }
      else {
        // stretch=1 scales to exactly w x h, so without a cropper crop to that ratio the way Cropper's autoCropArea: 1 does.
        canvasData = { naturalWidth: me.file.width, naturalHeight: me.file.height };
        const keepsFileRatio = this.isKeepRatioFormatSelected(me.formats[selectedFormatValue]) || !(ww > 0 && hh > 0);
        cropperData = this.centredCropBox(me.file.width, me.file.height, keepsFileRatio ? me.file.width / me.file.height : ww / hh);
      }

      urlParams += '&x1=' + Math.round(cropperData.x) + '&y1=' + Math.round(cropperData.y) +
        '&x2=' + Math.round(cropperData.x + cropperData.width) + '&y2=' + Math.round(cropperData.y + cropperData.height) +
        '&sw=' + canvasData.naturalWidth + '&sh=' + canvasData.naturalHeight + '&w=' + ww + '&h=' + hh + '&permalink=true&stretch=1';
    }
    else if ([-100, -101, -102].includes(selectedFormatValue)) { // -100: cover, -101: contain, -102: originalSize
      const fileWidth = me.file.width;
      const fileHeight = me.file.height;
      const fileAspectRatio = fileWidth / fileHeight

      const inputAspectRatio = widthInput / heightInput;

      if (selectedFormatValue == -100) {  // "cover"
        // The image, if larger than "container", will be shrunk down to cover the container
        let ratio = 1;
        if (widthInput < fileWidth || heightInput < fileHeight) {
          if (fileAspectRatio >= inputAspectRatio) {
            // ratio on height
            ratio = heightInput / fileHeight;
          }
          else {
            // ratio on width
            ratio = widthInput / fileWidth;
          }
        }
        ww = Math.round(fileWidth * ratio);
        hh = Math.round(fileHeight * ratio);
      }
      else if (selectedFormatValue == -101) {  // "contain"
        // The image, if larger than "container", will be shrunk down so that the container contains the image
        let ratio = 1;
        if (widthInput < fileWidth || heightInput < fileHeight) {
          if (fileAspectRatio >= inputAspectRatio) {
            // ratio on width
            ratio = widthInput / fileWidth;
          }
          else {
            // ratio on height
            ratio = heightInput / fileHeight;
          }
        }
        ww = Math.round(fileWidth * ratio);
        hh = Math.round(fileHeight * ratio);
      }
      else if (selectedFormatValue == -102) {  // "none" (i.e. original size)
        ww = fileWidth;
        hh = fileHeight;
      }
      // only width & height of interest for these two
      urlParams += `&w=${ww}&h=${hh}&permalink=true&stretch=1`;
    }

    // Only if using any of the default formats - i.e. "Image size"
    if (selectedFormatValue < 0) {
      // defaults.imageDownloadFileType
      if (["jpg", "png", "webp"].includes(me.config?.defaults?.imageDownloadFileType?.toLowerCase() ?? "")) {
        urlParams += `&format=${me.config.defaults.imageDownloadFileType.toLowerCase()}`;
      }
      // if using default "format" - use png/webp if file type is png/webp, else uses format file type
      else if (["png", "webp"].includes(me.file.type.extension)) {
        urlParams += `&format=${me.file.type.extension}`;
      }
      // The default formats carry no colour profile, so a CMYK or Adobe RGB source would reach the web page unconverted.
      urlParams += '&profile=srgb';
    }

    return {
      selectedFormatValue: selectedFormatValue,
      width: ww,
      height: hh,
      canvasData: canvasData,
      cropperData: cropperData,
      legacyUrlParams: urlParams
    };
  },

  // Everything the delivery needs from the view, read when the user clicks Done: the form stays
  // editable while the request runs, and what is delivered must be what the user confirmed.
  takeDelivery: function(me) {
    const sel = this.getSelection(me);
    const navigationLink = me.config.useNavigationLink === true ? me.navigationLink.value.trim() : '';
    return {
      file: me.file,
      folderId: me.selectedFolderId,
      sel: sel,
      filenameBase: me.filenameInput.value,
      description: me.fileDescription.value,
      altText: me.altInput.value,
      cropFormat: sel.deliversOriginal ? sel.cropFormat : me.formatSelector.options[me.formatSelector.selectedIndex].dataset.id,
      navigationLink: navigationLink,
      navigationLinkTarget: navigationLink && me.navigationLinkTarget.checked ? "_blank" : "_self",
      notice: me.cropperWarning
    };
  },

  buildSuccessObject: function(delivery, url, fileType) {
    const file = delivery.file;
    const sel = delivery.sel;
    const safeCanvasWidth = sel.canvasData?.naturalWidth ?? file.width ?? sel.width ?? null;
    const safeCanvasHeight = sel.canvasData?.naturalHeight ?? file.height ?? sel.height ?? null;
    const cropX = sel.cropperData?.x ?? 0;
    const cropY = sel.cropperData?.y ?? 0;
    const cropW = sel.cropperData?.width ?? 0;
    const cropH = sel.cropperData?.height ?? 0;
    let successObject = {
      id: file.id,
      mediaId: file.mediaId,
      folderId: delivery.folderId,
      url: url,
      name: file.name,
      filename: delivery.filenameBase + '.' + fileType,
      basetype: file.type.type,
      filetype: fileType,
      width: sel.width,
      height: sel.height,
      additionalInfo: file.additionalInfo,
      customFields: file.customFields,
      description: delivery.description,
      photographer: file.photographer,
      instructions: file.instructions,
      keywords: file.keywords,
      altText: delivery.altText,
      canvasWidth: safeCanvasWidth,
      canvasHeight: safeCanvasHeight,
      cropCoordinates: {
        x1: cropX,
        y1: cropY,
        x2: cropX + cropW,
        y2: cropY + cropH
      },
      cropWidth: cropW,
      cropHeight: cropH,
      isCropped: isCropped(cropX, cropY, cropW, cropH, safeCanvasWidth, safeCanvasHeight),
      cropFormat: delivery.cropFormat,
      ...assetFields(file)
    };
    if(delivery.navigationLink) {
      successObject.navigationLink = delivery.navigationLink;
      successObject.navigationLinkTarget = delivery.navigationLinkTarget;
    }
    return successObject;
  },

  // CDN flow: no downloads/{format} call. The resource is created with the original filename,
  // the crop/size/format selection is appended to the CDN URL as transform parameters.
  doCdnDownload: function(me, delivery, viewSession) {
    const _this = this;
    const sel = delivery.sel;
    const params = sel.deliversOriginal ? {} : buildImageParams(me, sel);
    const file = delivery.file;

    publish(me, file, params).then(this.whileViewOpen(me, viewSession, function(result) {
      const successObject = withCdn(_this.buildSuccessObject(delivery, result.url, fileTypeFor(file, params)), result.cdn);
      if (isSvg(file)) {
        _this.deliverCleanedSvg(me, delivery, successObject, viewSession);
        return;
      }
      me.isDownloading = false;
      _this.showDoneButtonDone(me);
      me.config.success(successObject);
    }), this.whileViewOpen(me, viewSession, function(err) {
      me.isDownloading = false;
      _this.resetDoneButton(me);
      showCdnError(me, file, 'CDN_CREATE_FAILED', err);
    }));
  },

  deliverCleanedSvg: function(me, delivery, successObject, viewSession) {
    const _this = this;
    const file = delivery.file;
    const notice = delivery.notice;
    addCleanedSvg(me, file, successObject).then(this.whileViewOpen(me, viewSession, function(result) {
      me.isDownloading = false;
      if (result.svgSanitized) {
        notice.textContent = translateSvgCleaning(me, 'CROPPER_SVG_CLEANED');
        notice.style.display = 'block';
      }
      _this.showDoneButtonDone(me);
      me.config.success(result);
    }), this.whileViewOpen(me, viewSession, function(err) {
      me.isDownloading = false;
      _this.resetDoneButton(me);
      showSvgCleaningError(me, file, err);
    }));
  },

  doDownload: function (me, o, delivery, viewSession) {
    const _this = this;
    const file = delivery.file;
    const sel = delivery.sel;
    const failDownload = function (message) {
      me.isDownloading = false;
      _this.resetDoneButton(me);
      alert(message);
    };
    if (!hasDownloadURL(o)) {
      failDownload(me.lang.translate('CROPPER_DOWNLOAD_FAILED'));
      return;
    }
    const downloadURL = o[0].downloadURL + sel.legacyUrlParams;

    var xhr = new XMLHttpRequest();
    xhr.open('GET', downloadURL);
    xhr.onload = this.whileViewOpen(me, viewSession, function () {
      if (xhr.readyState === 4) {
        if (xhr.status === 200 || xhr.status === 201) {
          try {
            var o = JSON.parse(xhr.responseText);
            const fileType = o.url.split('.').pop();
            if (isSvg(file)) {
              _this.deliverCleanedSvg(me, delivery, _this.buildSuccessObject(delivery, o.url, fileType), viewSession);
              return;
            }

            setTimeout(function () {
              me.isDownloading = false;
              me.config.success(_this.buildSuccessObject(delivery, o.url, fileType));
            }, 5);
            _this.showDoneButtonDone(me);
          } catch (e) {
            failDownload('ERR:doDownload, JSON');
          }
        } else {
          failDownload('ERR: doDownload, status: ' + xhr.status);
        }
      }
    });
    xhr.onerror = this.whileViewOpen(me, viewSession, function () {
      failDownload(me.lang.translate('CROPPER_DOWNLOAD_FAILED'));
    });
    xhr.send(null);

  },
  getAiAltText: function(me, langCode){
    me.api.get('file/' + me.file.id + `/aialttext?lang=${langCode}`, function (aiAltText) {
      me.altInput.value = aiAltText.alttext ?? me.altInput.value;
    }, function (o) {
      console.error('Error: Failed to get AI Alt text');
    });
  },
  validateURL: function(inputElement) {
    const urlToBeTested = (inputElement.value || '').trim();

    // allow empty value (no navigation link)
    if (urlToBeTested === '') {
      inputElement.setCustomValidity('');
      return;
    }

    try {
      const u = new URL(urlToBeTested);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        inputElement.setCustomValidity('');
      } else {
        inputElement.setCustomValidity('Invalid input: only http(s) URLs allowed');
      }
    } catch (e) {
      inputElement.setCustomValidity('Invalid input!');
    }
  },
  resetValidateURL: function(inputElement) {
    inputElement.setCustomValidity('');
  },
  centredCropBox: function(fileWidth, fileHeight, ratio) {
    const width = Math.min(fileWidth, fileHeight * ratio);
    // width / ratio can overshoot fileHeight by a float ulp.
    const height = Math.min(fileHeight, width / ratio);
    return { x: (fileWidth - width) / 2, y: (fileHeight - height) / 2, width: width, height: height };
  },
  isKeepRatioFormatSelected: function(selectedFormat) {
    // width or height must also be 0, else not valid
    return (selectedFormat?.keepRatio && (selectedFormat.width === 0 || selectedFormat.height === 0)) ?? false;
  },
  handleKeepRatioFormat: function(me, selectedFormat) {
    // "KeepRatio" and one of the dimensions is 0 - we need to calculate it based on the image's aspect ratio
    const imagerAspectRatio = me.file.width / me.file.height;
    if (selectedFormat.width === 0) {
      me.lastEntered.w = Math.round(selectedFormat.height * imagerAspectRatio);
      me.lastEntered.h = selectedFormat.height;
    } else {
      me.lastEntered.w = selectedFormat.width;
      me.lastEntered.h = Math.round(selectedFormat.width / imagerAspectRatio);
    }

    me.widthInput.value = me.lastEntered.w;
    me.heightInput.value = me.lastEntered.h;
    me.cropper?.setAspectRatio(imagerAspectRatio);
    me.cropper?.disable();
  }
};
