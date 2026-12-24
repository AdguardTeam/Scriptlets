function clickToLoad() {
    // The prefix is needed because sites often have a plain `origin` parameter in their URLs.
    const ORIGIN_URL_PARAM = '__origin';
    const EXT_UNBLOCK_PARAM = '__unblock';
    const CL_UNBLOCK_PARAM = '__adg_unblock_token';
    const CL_SPECIFIC_UNBLOCK_PARAM = '__adg_unblock';
    const BLOCKING_RULE_PARAM = '__adg_blocking_rule';

    const CLICK_EVENT = 'click';

    const params = new URLSearchParams(window.location.search);
    const clUnblockToken = params.get(CL_UNBLOCK_PARAM);
    const extUnblockToken = params.get(EXT_UNBLOCK_PARAM);
    // CoreLibs appends its own value last, the original URL may have the same parameter.
    const blockingRule = params.getAll(BLOCKING_RULE_PARAM).pop();

    /**
     * CoreLibs adds parameters to the original URL. MV2 passes it as a separate parameter.
     * The URL is not trusted, so only absolute HTTP(S) URLs are allowed: navigation to other schemes
     * may run code in the origin of this page.
     *
     * @returns {URL|null} The original URL, or null if it is not allowed or there is no unblock token.
     */
    const getOriginUrl = () => {
        if (!clUnblockToken && !extUnblockToken) {
            return null;
        }
        try {
            const url = new URL(clUnblockToken ? window.location.href : params.get(ORIGIN_URL_PARAM));
            return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
        } catch {
            return null;
        }
    };

    const clickTitleElem = document.getElementById('clickToLoadTitle');
    const clickSubtitleElem = document.getElementById('clickToLoadSubtitle');
    const clickButtonElem = document.getElementById('clickToLoadLink');

    // translations for our languages
    const translationsData = {
        en: {
            title: 'Content blocked by AdGuard',
            button: 'Click to load',
        },
        ru: {
            title: 'AdGuard заблокировал загрузку контента',
            button: 'Всё равно загрузить',
        },
        es: {
            title: 'Contenido bloqueado por AdGuard',
            button: 'Pulsa para cargar',
        },
        fr: {
            title: 'Contenu bloqué par AdGuard',
            button: 'Cliquez pour télécharger',
        },
        it: {
            title: 'Contenuti bloccati da AdGuard',
            button: 'Clicca per scaricare',
        },
        de: {
            title: 'Inhalt blockiert durch AdGuard',
            button: 'Trotzdem laden',
        },
        'zh-cn': {
            title: 'AdGuard 已将该内容屏蔽',
            button: '点击加载',
        },
        'zh-tw': {
            title: 'AdGuard 已將該內容封鎖',
            button: '點按載入',
        },
        ko: {
            title: 'AdGuard에 의해 차단된 콘텐츠',
            button: '로드하려면 클릭하세요',
        },
        ja: {
            title: 'AdGuardがコンテンツをブロックしました。',
            button: '読み込むにはこちらをクリック',
        },
        uk: {
            title: 'AdGuard заблокував завантаження вмісту',
            button: 'Однаково завантажити',
        },
    };

    /**
     * Returns translations data for navigator.language
     * or 'en' if navigator.language is not supported
     *
     * @returns {object} data for one locale with 'title' and 'button' keys
     */
    const getTranslations = () => {
        const baseLocaleData = translationsData.en;
        try {
            const currentLocale = navigator.language.toLowerCase();
            let localeData = translationsData[currentLocale];
            if (!localeData) {
                const lang = currentLocale.split('-')[0];
                localeData = translationsData[lang];
            }
            if (!localeData) {
                localeData = baseLocaleData;
            }
            return localeData;
        } catch (e) {
            return baseLocaleData;
        }
    };
    const translations = getTranslations();

    clickTitleElem.textContent = translations.title;
    const originUrl = getOriginUrl();
    if (!originUrl) {
        clickButtonElem.remove();
        return;
    }

    const displayUrl = new URL(originUrl.href);
    if (clUnblockToken) {
        // Strip the CoreLibs suffix without re-encoding the original query.
        const parts = displayUrl.search.split('&');
        const tokenIndex = parts.findIndex((part) => new URLSearchParams(part).has(CL_UNBLOCK_PARAM));
        displayUrl.search = parts.slice(0, tokenIndex).join('&');
    }
    clickSubtitleElem.textContent = displayUrl.href;
    clickButtonElem.href = displayUrl.href;
    clickButtonElem.title = displayUrl.href;
    clickButtonElem.textContent = translations.button;

    // The URL of a CoreLibs page already contains the unblock token, so only the flag is added to it.
    const unblockParam = clUnblockToken
        ? `${CL_SPECIFIC_UNBLOCK_PARAM}=1`
        : `${EXT_UNBLOCK_PARAM}=${encodeURIComponent(extUnblockToken)}`;
    const unblockUrl = new URL(originUrl.href);
    unblockUrl.search += `${unblockUrl.search ? '&' : ''}${unblockParam}`;

    const loadContent = () => {
        window.location.replace(unblockUrl.href);
    };

    clickButtonElem.addEventListener(CLICK_EVENT, (e) => {
        // check whether the button clicked by user
        if (e.isTrusted === false) {
            return;
        }

        e.preventDefault();
        e.stopPropagation();
        loadContent();
    });

    /**
     * Checks whether the rule has 'frame' or 'subdocument' modifier
     *
     * @param {string} rule blocking rules passed into redirect
     * @returns {boolean}
     */
    const hasFrameModifier = (rule) => {
        const substringAfter = (str, separator) => {
            const index = str.indexOf(separator);
            return index < 0 ? '' : str.substring(index + separator.length);
        };
        const FRAME_MARKER = 'frame';
        const SUBDOCUMENT_MARKER = 'subdocument';
        const ruleModifiers = substringAfter(rule, '$').split(',');
        return ruleModifiers.includes(FRAME_MARKER)
            || ruleModifiers.includes(SUBDOCUMENT_MARKER);
    };
    /**
     * Checks whether script runs inside a frame
     *
     * @returns {boolean}
     */
    const isInsideFrame = () => window.self !== window.top;

    // click through immediately for corelibs
    // if blockingRule passed and there is "frame" type in rule but webpage is not a frame
    // AG-10697, paragraph 4.1
    if (clUnblockToken && blockingRule && hasFrameModifier(blockingRule) && !isInsideFrame()) {
        loadContent();
    }
}

clickToLoad();
