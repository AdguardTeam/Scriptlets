# <a id="trusted-scriptlets"></a> Available Trusted Scriptlets

- [trusted-click-element](#trusted-click-element)
- [trusted-create-element](#trusted-create-element)
- [trusted-dispatch-event](#trusted-dispatch-event)
- [trusted-json-set-fetch-response](#trusted-json-set-fetch-response)
- [trusted-json-set-xhr-response](#trusted-json-set-xhr-response)
- [trusted-json-set](#trusted-json-set)
- [trusted-prevent-xhr](#trusted-prevent-xhr)
- [trusted-prune-inbound-object](#trusted-prune-inbound-object)
- [trusted-replace-argument](#trusted-replace-argument)
- [trusted-replace-fetch-response](#trusted-replace-fetch-response)
- [trusted-replace-node-text](#trusted-replace-node-text)
- [trusted-replace-outbound-text](#trusted-replace-outbound-text)
- [trusted-replace-xhr-response](#trusted-replace-xhr-response)
- [trusted-set-attr](#trusted-set-attr)
- [trusted-set-constant](#trusted-set-constant)
- [trusted-set-cookie-reload](#trusted-set-cookie-reload)
- [trusted-set-cookie](#trusted-set-cookie)
- [trusted-set-local-storage-item](#trusted-set-local-storage-item)
- [trusted-set-session-storage-item](#trusted-set-session-storage-item)
- [trusted-suppress-native-method](#trusted-suppress-native-method)

* * *

## <a id="trusted-click-element"></a> ⚡️ trusted-click-element

> Added in v1.7.3.

Clicks selected elements in a strict sequence, ordered by selectors passed,
and waiting for them to render in the DOM first.
First matched element is clicked unless `containsText` is specified.
If `containsText` is specified, then it searches for all given selectors and clicks
the first element containing the specified text.
Deactivates after all elements have been clicked or by timeout (configurable).
Click behavior can be forced to native dispatch through `extraMatch`.

### Syntax

```text
example.com#%#//scriptlet('trusted-click-element', selectors[, extraMatch[, delay[, reload[, observerTimeout]]]])
```
<!-- markdownlint-disable-next-line line-length -->
- `selectors` — required, string with query selectors delimited by comma. The scriptlet supports `>>>` combinator to select elements inside open shadow DOM. For usage, see example below.
  Commas inside pseudo-classes, e.g. `:is(.accept, .agree)`, and quoted attribute values are not delimiters.
  Empty selectors, e.g. after a trailing comma, and ones with only a CSS comment are skipped.
  If any selector is invalid, it is logged with the reason and no element is clicked.
  XPath expressions are supported as well, if wrapped in `xpath()`, e.g. `xpath(//button[text()="Accept"])`;
  commas inside `xpath()` are not delimiters either. Relative paths without `>>>` combinator, or before it,
  are evaluated against the `html` element, so e.g. `xpath(body//button)` selects buttons of the page,
  but `xpath(html/body//button)` selects nothing. XPath can be combined with `>>>` combinator,
  then absolute paths after it, e.g. `xpath(//button)`, select elements of the whole shadow tree.
  It applies to absolute paths in predicates as well, e.g. `//title` in
  `xpath(.//button[contains(//title, "Accept")])` after `>>>` does not select the page title.
  But Chromium-based browsers before version 146 evaluate absolute paths after `>>>` against the document,
  so there `xpath(//button)` selects nothing, as elements outside of the shadow tree are skipped,
  and `//title` in a predicate selects the page title. For rules which should work in all browsers,
  use relative paths with `descendant-or-self::` axis after `>>>` instead.
  Shadow root cannot be an XPath context node, so relative paths after `>>>` are evaluated
  against each top-level element of the shadow root. Use `descendant-or-self::` axis to select elements
  at any level of the shadow DOM, e.g. `xpath(descendant-or-self::button)`, as `xpath(.//button)`
  skips top-level elements. Positional predicates of relative paths are applied to each top-level element
  separately, e.g. `xpath((descendant-or-self::button)[2])` selects the second button of a top-level element,
  unlike `xpath((//button)[2])`, which selects the second button of the shadow tree. XPath errors which occur
  only on evaluation of page elements, e.g. a type error in a predicate like `xpath(//input[count(1)])`,
  may not be detected and are not logged, and such expression selects nothing while the error occurs,
  or after `>>>` only the elements of top-level elements of the shadow root without the error.
- `extraMatch` — optional, extra condition to check on a page;
   allows to match `cookie`, `localStorage` and specified text;
can be set as `name:key[=value]` where `value` is optional.
If `cookie`/`localStorage` starts with `!` then the element will only be clicked
if specified `cookie`/`localStorage` item does not exist.
Multiple conditions are allowed inside one `extraMatch` but they should be delimited by comma
and each of them should match the syntax. Possible `names`:
    - `cookie` — test string or regex against cookies on a page
    - `localStorage` — check if localStorage item is present
    - `containsText` — check if clicked element contains specified text
    - `clickType` — set click behavior; supported value is `native`,
      other values are logged and the default click behavior is used
    - `isTrusted` — set which click-related events have `isTrusted` spoofed to `true`; supported value is `all`,
      other values are logged and the default is used. By default, only the clicks of the scriptlet are spoofed,
      and the clicks which labels forward from them to their controls. With `all`, the page's own events are spoofed
      as well, e.g. a click which a page handler dispatches on another element in response, but it may break
      the page, so use it only if the page does not accept the clicks of the scriptlet otherwise:
        - spoofed events are `click`, `mousedown`, `mouseup`, `mouseover`, `mouseenter`, `pointerdown`,
          `pointerup`, `pointerover` and `pointerenter`
        - events are spoofed only for listeners added by `addEventListener()` after the scriptlet has run;
          inline `on...` handlers receive spoofed events only on the clicked element, and only during an event
          of the scriptlet of the same type: that event, the click which a label forwards from it, and with `all`,
          the page's own events of that type dispatched on the clicked element meanwhile, so other page events
          may reach inline handlers unspoofed even with `all`
        - listeners receive a proxy of a spoofed event, so it is not the same object as `window.event`,
          and a page guard which compares them may still fail
        - a click which the page dispatches on a label's control during the click of the scriptlet,
          or on any element of the closed shadow root which contains such control, or on its host,
          is spoofed by default as well, as it cannot be told apart from the forwarded one
        - a label in a closed shadow root which wraps the slot of the clicked element is not found,
          as the slot is not exposed, so the click which it forwards is spoofed only with `all`
        - `all` is enabled for the whole page until it is reloaded, including the clicks of other rules,
          and may break the page, e.g. its guards which compare events, or its code which passes events
          to native methods, as listeners receive proxies of them,
          see [#582](https://github.com/AdguardTeam/Scriptlets/issues/582)
        - `isTrusted:all` can be combined with other conditions in any order, but for compatibility with older
          versions of the scriptlet, which do not support it, it should be the first or the only condition,
          e.g. `isTrusted:all, !cookie:consent`: older versions ignore it only there, but take it after another
          condition as a part of that condition's value, e.g. with `!cookie:consent, isTrusted:all` they click
          regardless of the `consent` cookie, and with `containsText:Accept, isTrusted:all` they never click
- `delay` — optional, time in **ms** to delay scriptlet execution, defaults to instant execution.
  Must be a number less than `observerTimeout` (default 10 _seconds_)
  which can be configured.
- `reload` — optional, string with reloadAfterClick marker and optional value. Possible values:
    - `reloadAfterClick` - reloads the page after all elements have been clicked,
       with default delay — 500ms
    - colon-separated pair `reloadAfterClick:value` where
        - `value` — time delay in milliseconds before reloading the page, after all elements
           have been clicked. Must be a number less than `observerTimeout`.
- `observerTimeout` — optional, time in **seconds** to use
  instead default 10 seconds observer timeout.
  Must be an integer number and more than 0.

<!-- markdownlint-disable line-length -->

### Examples

1. Click single element by selector

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]')
    ```

1. Delay click execution by 500ms

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', '', '500')
    ```

1. Click multiple elements by selector with a delay

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"], button[name="check"], input[type="submit"][value="akkoord"]', '', '500')
    ```

1. Match cookies by keys using regex and string

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', 'cookie:userConsentCommunity, cookie:/cmpconsent|cmp/')
    ```

1. Match by cookie key=value pairs using regex and string

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', 'cookie:userConsentCommunity=true, cookie:/cmpconsent|cmp/=/[a-z]{1,5}/')
    ```

1. Match by localStorage item 'promo' key

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', 'localStorage:promo')
    ```

1. Click multiple elements with delay and matching by both cookie string and localStorage item

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"], input[type="submit"][value="akkoord"]', 'cookie:cmpconsent, localStorage:promo', '250')
    ```

1. Click element only if clicked element contains text `Accept cookie`

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button', 'containsText:Accept cookie')
    ```

1. Click element only if cookie with name `cmpconsent` does not exist

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', '!cookie:cmpconsent')
    ```

1. Click element only if specified cookie string and localStorage item does not exist

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', '!cookie:consent, !localStorage:promo')
    ```

1. Force native click dispatch even if React handlers are detected

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', 'clickType:native')
    ```

1. Spoof `isTrusted` for all click-related events on the page, e.g. if a page handler of the click
   dispatches another click which should be trusted as well. It may break the page, see `isTrusted` above

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'div.toggle', 'isTrusted:all')
    ```

1. Spoof `isTrusted` for all click-related events on the page and click element only if cookie with name `consent`
   does not exist; `isTrusted:all` should go first for compatibility with older versions, see `isTrusted` above

    ```adblock
    example.com#%#//scriptlet('trusted-click-element', 'div.toggle', 'isTrusted:all, !cookie:consent')
    ```

1. Click element inside open shadow DOM, which could be selected by `div > button`, but is inside shadow host element with host element selected by `article .container`

   ```adblock
   example.com#%#//scriptlet('trusted-click-element', 'article .container > div#host >>> div > button')
   ```

1. Click element selected by XPath expression, e.g. button containing text `Accept`

   ```adblock
   example.com#%#//scriptlet('trusted-click-element', 'xpath(//button[contains(text(), "Accept")])')
   ```

1. Click element at any level of open shadow DOM, selected by relative XPath expression,
   with shadow host element selected by `div#host`. Unlike absolute path `xpath(//button[text()="Accept"])`,
   it works in Chromium-based browsers before version 146 as well

   ```adblock
   example.com#%#//scriptlet('trusted-click-element', 'div#host >>> xpath(descendant-or-self::button[text()="Accept"])')
   ```

1. Click elements after 1000ms delay and reload page after all elements have been clicked with 200ms delay

   ```adblock
   example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"], button[name="check"], input[type="submit"][value="akkoord"]', '', '1000', 'reloadAfterClick:200')
   ```

1. Extend observer timeout to 40 seconds to allow clicking elements that appear after user interaction

   ```adblock
   example.com#%#//scriptlet('trusted-click-element', 'button[name="agree"]', '', '', '', '40')
   ```

<!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-click-element.ts)

* * *

## <a id="trusted-create-element"></a> ⚡️ trusted-create-element

> Added in v1.10.1.

Creates an element with specified attributes and text content, and appends it to the specified parent element.

### Syntax

<!-- markdownlint-disable line-length -->

```text
example.com#%#//scriptlet('trusted-create-element', parentSelector, tagName[, attributePairs[, textContent[, cleanupDelayMs]]])
```

<!-- markdownlint-enable line-length -->

- `parentSelector` — required, CSS selector of the parent element to append the created element to.
- `tagName` — required, tag name of the created element.
- `attributePairs` — optional, space-separated list of attribute name and value pairs separated by `=`.
  Value can be omitted. If value is set, it should be wrapped in quotes.
  If quotes are needed inside value, they should be escaped with backslash.
  Defaults to no attributes.
- `textContent` — optional, text content of the created element. Defaults to empty string.
- `cleanupDelayMs` — optional, delay in milliseconds before the created element is removed from the DOM.
  Defaults to no cleanup.

### Examples

1. Create a div element with a single attribute

    ```adblock
    example.com#%#//scriptlet('trusted-create-element', 'body', 'div', 'data-cur="1"')
    ```

1. Create a div element with text content

    ```adblock
    example.com#%#//scriptlet('trusted-create-element', 'body', 'div', '', 'Hello world!')
    ```

1. Create a button element with multiple attributes, including attribute without value, and text content

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.com#%#//scriptlet('trusted-create-element', 'body', 'button', 'disabled aria-hidden="true" style="width: 0px"', 'Press here')
    ```

    <!-- markdownlint-enable line-length -->

1. Create a button element with an attribute whose value contains quotes

    ```adblock
    example.com#%#//scriptlet('trusted-create-element', 'body', 'button', 'data="a\\"quote"')
    ```

1. Create a paragraph element with text content and remove it after 5 seconds

    ```adblock
    example.com#%#//scriptlet('trusted-create-element', '.container > article', 'p', '', 'Hello world!', '5000')
    ```

[Scriptlet source](../src/scriptlets/trusted-create-element.ts)

* * *

## <a id="trusted-dispatch-event"></a> ⚡️ trusted-dispatch-event

> Added in v1.11.1.

Dispatches a custom event on a specified target.

### Syntax

```text
example.org#%#//scriptlet('trusted-dispatch-event', event[, target])
```

- `event` — required, name of the event to dispatch
- `target` — optional, target on which event will be invoked. Possible values:
    - CSS selector — dispatch event on the element with the specified selector
    - `window` — dispatch event on the window object
    - if not set, then "document" is used — it's default value

### Examples

1. Dispatches a custom event "click" on the document.

    ```adblock
    example.org#%#//scriptlet('trusted-dispatch-event', 'click')
    ```

2. Dispatches a custom event "submit" on the element with the class "test".

    ```adblock
    example.org#%#//scriptlet('trusted-dispatch-event', 'submit', '.test')
    ```

3. Dispatches a custom event "load" on the window object.

    ```adblock
    example.org#%#//scriptlet('trusted-dispatch-event', 'load', 'window')
    ```

[Scriptlet source](../src/scriptlets/trusted-dispatch-event.ts)

* * *

## <a id="trusted-json-set-fetch-response"></a> ⚡️ trusted-json-set-fetch-response

> Added in v2.3.0.

Sets a property at the given path in the JSON response of a fetch call.
If the path does not exist, it is created together with any missing intermediate objects.

### Syntax

<!-- markdownlint-disable line-length -->

```text
example.org#%#//scriptlet('trusted-json-set-fetch-response', propsPath, argumentValue[, requiredInitialProps[, propsToMatch[, stack[, mode[, verbose]]]]])
```

<!-- markdownlint-enable line-length -->

- `propsPath` — required, dot-separated path to the property to set.
  Supports wildcards `*` and `[]`, and value filtering with `.[=].value`.
  In `jsonpath` mode only single JSONPath prune expression is supported.
- `argumentValue` — required, value to write at the target path.
  Supports the same constants, `json:{...}`, and `replace:/regex/replacement/` syntax
  as `trusted-json-set`, including `$now$`, `$currentDate$`, and `$currentISODate$` time keywords
  which may be used in any part of the value, e.g. `json:{"count":1,"firstTime":$now$}`.
  In `jsonpath` mode this argument may be omitted when `propsPath` already includes
  an inline mutation suffix such as `=` or `+=`.
- `requiredInitialProps` — optional, space-separated list of property paths
  which must all be present for the modification to occur.
- `propsToMatch` — optional, string of space-separated properties to match.
  Possible props:
    - string or regular expression for matching the URL passed to fetch call;
    - colon-separated pairs `name:value` for matching fetch init options.
- `stack` — optional, string or regular expression that must match the current function call stack trace.
- `mode` — optional, syntax mode selector.
  Supported values:
    - `legacy` — force the existing legacy path syntax
    - `jsonpath` — force JSONPath syntax
  If omitted, the scriptlet detects JSONPath automatically for clearly JSONPath-shaped expressions.
- `verbose` — optional, if set to `true`, the scriptlet will log the original and modified JSON content.

> Scriptlet does nothing if response body cannot be converted to JSON.
> If the response is line-delimited JSON, each JSON line is processed independently.

### Examples

<!-- markdownlint-disable line-length -->

1. Sets `ads.enabled` to `false` in the JSON response of any fetch call

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', 'ads.enabled', 'false')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', '$.ads.enabled', 'false')
    ```

1. Creates `config.flags.blocked` path in matching fetch responses

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', 'config.flags.blocked', 'true', '', 'api/config')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', '$.+={"config":{"flags":{"blocked":true}}}', '', '', 'api/config')
    ```

1. Merges a parsed JSON object into an existing response object property

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', 'foo', 'json:{"a":{"test":1},"b":{"c":1}}')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', '$.foo', 'json:{"a":{"test":1},"b":{"c":1}}')
    ```

1. Replaces a value in the JSON response using a regular expression

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', 'foo', 'replace:/advertisement/article/')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-fetch-response', '$.foo=replace({"regex":"advertisement","replacement":"article"})')
    ```

<!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-json-set-fetch-response.ts)

* * *

## <a id="trusted-json-set-xhr-response"></a> ⚡️ trusted-json-set-xhr-response

> Added in v2.3.0.

Sets a property at the given path in the JSON response of an XMLHttpRequest call.
If the path does not exist, it is created together with any missing intermediate objects.

### Syntax

<!-- markdownlint-disable line-length -->

```text
example.org#%#//scriptlet('trusted-json-set-xhr-response', propsPath, argumentValue[, requiredInitialProps[, propsToMatch[, stack[, mode[, verbose]]]]])
```

<!-- markdownlint-enable line-length -->

- `propsPath` — required, dot-separated path to the property to set.
  Supports wildcards `*` and `[]`, and value filtering with `.[=].value`.
  In `jsonpath` mode only single JSONPath prune expression is supported.
- `argumentValue` — required, value to write at the target path.
  Supports the same constants, `json:{...}`, and `replace:/regex/replacement/` syntax as `trusted-json-set`,
  including `$now$`, `$currentDate$`, and `$currentISODate$` time keywords
  which may be used in any part of the value, e.g. `json:{"count":1,"firstTime":$now$}`.
  In `jsonpath` mode this argument may be omitted when `propsPath` already includes
  an inline mutation suffix such as `=` or `+=`.
- `requiredInitialProps` — optional, space-separated list of property paths
  which must all be present for the modification to occur.
- `propsToMatch` — optional, string of space-separated properties to match for extra condition.
- `stack` — optional, string or regular expression that must match the current function call stack trace.
- `mode` — optional, syntax mode selector.
  Supported values:
    - `legacy` — force the existing legacy path syntax
    - `jsonpath` — force JSONPath syntax
  If omitted, the scriptlet detects JSONPath automatically for clearly JSONPath-shaped expressions.
- `verbose` — optional, if set to `true`, the scriptlet will log the original and modified JSON content.

> Scriptlet does nothing if response body cannot be converted to JSON.
> If the response is line-delimited JSON, each JSON line is processed independently.

### Example

<!-- markdownlint-disable line-length -->

1. Sets `foo` property to `{"a":{"test":1},"b":{"c":1}}` in the JSON response of any XMLHttpRequest call:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-xhr-response', 'foo', 'json:{"a":{"test":1},"b":{"c":1}}')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-xhr-response', '$.foo', 'json:{"a":{"test":1},"b":{"c":1}}')
    ```

1. Creates `config.flags.blocked` path in matching XMLHttpRequest responses

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-xhr-response', 'config.flags.blocked', 'true', '', 'api/config')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-xhr-response', '$.+={"config":{"flags":{"blocked":true}}}', '', '', 'api/config')
    ```

1. Replaces a value in the JSON response using a regular expression

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-xhr-response', 'foo', 'replace:/advertisement/article/')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set-xhr-response', '$.foo=replace({"regex":"advertisement","replacement":"article"})')
    ```

<!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-json-set-xhr-response.ts)

* * *

## <a id="trusted-json-set"></a> ⚡️ trusted-json-set

> Added in v2.3.0.

Intercepts a specified method and sets a property at the given path in the JSON value selected by `jsonSource`.
If the path does not exist, it is created, including any missing intermediate objects.
If `propsPath` is omitted, the scriptlet switches to logging-only mode and logs the original selected content.

Depending on `jsonSource`, the scriptlet can modify:

1. one or more arguments;
1. the intercepted method `thisArg`;
1. the return value if it is an object or a JSON string;
   if it is a native `Promise`, e.g. of `Response.prototype.json`, the value it is fulfilled with is modified
   instead, and a new promise of the modified value is returned.
   Promises of polyfills or libraries which replace `window.Promise`, e.g. zone.js, are not supported.

### Syntax

<!-- markdownlint-disable line-length -->

```text
example.org#%#//scriptlet('trusted-json-set', methodPath[, propsPath[, argumentValue[, requiredInitialProps[, jsonSource[, stack[, mode[, verbose]]]]]]])
```

<!-- markdownlint-enable line-length -->

- `methodPath` — required, chain of dot-separated properties leading to the target method,
  e.g. `JSON.stringify`, `JSON.parse`.
  The method may receive a JSON object as its first argument or return one.
- `propsPath` — optional, dot-separated path to the property to set.
  If omitted, the scriptlet logs the original selected content and does not mutate it.
  Supports wildcards:
    - `*` — matches any object property key
    - `[]` — matches any array element index
  Supports value filtering: append `.[=].value` to only modify nodes where the property equals `value`.
  In `jsonpath` mode this may also be a full JSONPath mutation expression such as `$..*[?(@.price==8.99)].price=10`.
  JSONPath mode accepts only one expression string in `propsPath`; it does not
  support combining multiple independent JSONPath expressions in one argument.
- `argumentValue` — required when `propsPath` is provided, the value to write at the target path.
  Ignored in logging-only mode.
  Can be one of the predefined constants:
    - `undefined`
    - `false`
    - `true`
    - `null`
    - `NaN`
    - numeric value, e.g. `42` or `-1`
    - `emptyObj` — empty object
    - `emptyArr` — empty array
    - `noopFunc` — function with empty body
    - `noopCallbackFunc` — function returning noopFunc
    - `trueFunc` — function returning true
    - `falseFunc` — function returning false
    - `throwFunc` — function throwing an error
    - `noopPromiseResolve` — function returning `Promise` resolved with an empty response
    - `noopPromiseReject` — function returning `Promise.reject()`
    - `$remove$` — in `jsonpath` mode, removes each property or array item matched by `propsPath`
    - any other string is set as a string literal

  Can contain time keywords which are resolved before the value is set:
    - `$now$` — current time in ms, e.g. `1667915146503`
    - `$currentDate$` — current date as string, e.g. `Tue Nov 08 2022 13:53:19 GMT+0300`
    - `$currentISODate$` — current date in the date time string format, e.g. `2022-11-08T13:53:19.650Z`

  Keywords listed above can be used as a whole value or as a part of it,
  and more than one keyword can be used in it, e.g. `json:{"count":1,"firstTime":$now$}`.
  In `replace:/regex/replacement/` and `replace({...})` values
  keywords are resolved in the replacement only, the regexp is used as is.

  Can also be a replacement applied to the current string value at the target path,
  in the format `replace:/regex/replacement/`:
    - `replace:/foo/bar/` — replaces the first occurrence of `foo` with `bar`
    - `replace:/foo/bar/g` — replaces all occurrences

  Or `json:{...}` — parses the provided `JSON` value, can be used to apply multiple modifications at once.
  If the current target value is also an object, the parsed object is merged into it.
  In `jsonpath` mode this argument becomes optional when `propsPath` already includes
  an inline mutation suffix such as `=` or `+=`; it may also be set to `$remove$`
  to remove the nodes matched by `propsPath`.
- `requiredInitialProps` — optional, space-separated list of property paths.
  All listed paths must be present in the JSON object for the modification to occur.
  In logging-only mode, this argument is treated as a string, regular-expression,
  or JSONPath filter against the selected content, and only matching payloads are logged.
  In `jsonpath` mode, express such preconditions directly in `propsPath`
  with JSONPath guards and filters instead of using this argument.
- `jsonSource` — optional, where to read and modify the JSON value from. Defaults to `result`.
  Supported values:
    - `arg` — only the first argument
    - `arg:N` — only argument `N` using 0-based indexing, e.g. `arg:1`
    - `arg:N|M|K` — only the listed arguments using 0-based indexing, e.g. `arg:0|1|3`
    - `args` — all arguments
    - `this` — `thisArg` of the intercepted method
    - `result` — only the return value
    - `all` — all arguments, `thisArg`, and the return value
- `stack` — optional, string or regular expression that must match the current function call stack trace;
  if a regular expression is invalid it will be skipped.
  It is matched when the method is called, also if the value of a returned `Promise` is modified later.
- `mode` — optional, syntax mode selector.
  Supported values:
    - `legacy` — force the existing legacy path syntax
    - `jsonpath` — force JSONPath syntax and treat `propsPath` as a JSONPath selector
  If omitted, the scriptlet detects JSONPath automatically only for clearly JSONPath-shaped expressions,
  otherwise it falls back to legacy syntax.
- `verbose` — optional.
  In mutation mode, if set to `true`, the scriptlet logs the original and modified JSON content
  only when a write actually happens.
  In logging-only mode, the original content is logged even without `verbose`.

> [!IMPORTANT]
> Please note that, if `requiredInitialProps` is not specified, the scriptlet will attempt to set
> the value at the target path even if it does not exist, unless the path includes wildcards (`*`),
> array element index (`[]`), or value filters (`.[=].value`).

### Examples

<!-- markdownlint-disable line-length -->

1. Sets `ads.enabled` to `false` in the result of `JSON.parse`

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'ads.enabled', 'false')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.ads.enabled', 'false')
    ```

    For instance, the following call:

    ```js
    JSON.parse('{"ads":{"enabled":true},"content":"article"}')
    ```

    Input JSON:

    ```json
    {
        "ads": { "enabled": true },
        "content": "article"
    }
    ```

    Output:

    ```json
    {
        "ads": { "enabled": false },
        "content": "article"
    }
    ```

1. Creates a new nested path `config.ads.blocked` and sets it to `true` in `JSON.stringify` input;
   missing intermediate objects are created automatically

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.stringify', 'config.ads.blocked', 'true')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.stringify', '$.config+={"ads":{"blocked":true}}')
    ```

    For instance, the following call:

    ```js
    JSON.stringify({ config: {} })
    ```

    Input JSON:

    ```json
    { "config": {} }
    ```

    Output:

    ```json
    { "config": { "ads": { "blocked": true } } }
    ```

1. Sets `enabled` to `false` for every element in the `items` array using the `[]` wildcard

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'items.[].enabled', 'false')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.items.*.enabled', 'false')
    ```

    Input JSON:

    ```json
    {
        "items": [
            { "id": 1, "enabled": true },
            { "id": 2, "enabled": true }
        ]
    }
    ```

    Output:

    ```json
    {
        "items": [
            { "id": 1, "enabled": false },
            { "id": 2, "enabled": false }
        ]
    }
    ```

1. Uses the `*` wildcard and the value filter `.[=].true`
   to set `enabled` only for nodes where it currently equals `true`

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'items.*.enabled.[=].true', 'false')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.items.*[?(@.enabled==true)].enabled', 'false')
    ```

    Input JSON:

    ```json
    {
        "items": {
            "a": { "enabled": true },
            "b": { "enabled": 1 }
        }
    }
    ```

    Output:

    ```json
    {
        "items": {
            "a": { "enabled": false },
            "b": { "enabled": 1 }
        }
    }
    ```

1. Replaces part of a string value at the target path using the `replace:` syntax

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'content', 'replace:/advertisement/article/')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.content=replace({"regex":"advertisement","replacement":"article"})')
    ```

    Input JSON:

    ```json
    { "content": "The advertisement block" }
    ```

    Output:

    ```json
    { "content": "The article block" }
    ```

1. Merges a parsed JSON object into the existing target object using the `json:` marker

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'foo', 'json:{"a":{"test":1},"b":{"c":1}}')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.foo', 'json:{"a":{"test":1},"b":{"c":1}}')
    ```

    Input JSON:

    ```json
    { "foo": { "a": { "old": 0 }, "c": 3 } }
    ```

    Output:

    ```json
    { "foo": { "a": { "test": 1 }, "c": 3, "b": { "c": 1 } } }
    ```

1. Only modifies the JSON object if `tracking.enabled` property is present

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'tracking.enabled', 'false', 'tracking.enabled', 'result')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '[?(@.tracking.enabled)]$.tracking.enabled', 'false', '', 'result')
    ```

    Input JSON:

    ```json
    { "tracking": { "enabled": true }, "meta": { "v": 1 } }
    ```

    Output:

    ```json
    { "tracking": { "enabled": false }, "meta": { "v": 1 } }
    ```

1. Logs the original `JSON.parse` result without modifying it

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse')
    ```

1. Logs only `JSON.parse` results containing a specific string

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '', '', '"id":"117458"')
    ```

1. Logs only `JSON.parse` results matching a JSONPath selector

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '', '', '$.tracking.enabled')
    ```

1. Removes `ads.enabled` from the parsed object in `JSONPath` mode

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.ads', '$remove$')
    ```

    Input JSON:

    ```json
    { "ads": { "enabled": true, "type": "banner" }, "content": "article" }
    ```

    Output:

    ```json
    { "content": "article" }
    ```

1. Modifies the first argument before the target method is called

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'window.sendPayload', 'ads.enabled', 'false', '', 'arg:0')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'window.sendPayload', '$.ads.enabled', 'false', '', 'arg:0')
    ```

1. Modifies selected arguments before the target method is called

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'window.sendPayload', 'ads.enabled', 'false', '', 'arg:0|2')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'window.sendPayload', '$.ads.enabled', 'false', '', 'arg:0|2')
    ```

1. Only applies when the call originates from a script matching the `adManager` stack trace

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', 'ads.enabled', 'false', '', 'result', 'adManager')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'JSON.parse', '$.ads.enabled', 'false', '', 'result', 'adManager')
    ```

    Input:

    ```js
    function adManager() {
        return JSON.parse('{"ads":{"enabled":true},"content":"article"}');
    }
    ```

    Output:

    ```js
    { ads: { enabled: false }, content: 'article' }
    ```

1. Sets `ads.enabled` to `false` in the value which the `Promise` returned by `Response.prototype.json` is fulfilled with

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'Response.prototype.json', 'ads.enabled', 'false')
    ```

    or `JSONPath` syntax:

    ```adblock
    example.org#%#//scriptlet('trusted-json-set', 'Response.prototype.json', '$.ads.enabled', 'false')
    ```

    For instance, the following call:

    ```js
    const data = await new Response('{"ads":{"enabled":true},"content":"article"}').json();
    ```

    Output:

    ```js
    { ads: { enabled: false }, content: 'article' }
    ```

<!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-json-set.ts)

* * *

## <a id="trusted-prevent-xhr"></a> ⚡️ trusted-prevent-xhr

> Added in v2.5.0.

Prevents `xhr` calls if **all** given parameters match.

Trusted version of [prevent-xhr](./about-scriptlets.md#prevent-xhr).
In addition to everything `prevent-xhr` supports, `trusted-prevent-xhr`
can return **arbitrary literal text** as the response body.

Related UBO scriptlet:
https://github.com/gorhill/uBlock/wiki/Resources-Library#no-xhr-ifjs-

### Syntax

```text
example.org#%#//scriptlet('trusted-prevent-xhr'[, propsToMatch[, directive]])
```

- `propsToMatch` — optional, string of space-separated properties to match; possible props:
    - string or regular expression for matching the URL passed to `XMLHttpRequest.open()` call;
      empty string or wildcard `*` for all `XMLHttpRequest.open()` calls match
        - colon-separated pairs `name:value` where
            - `name` is XMLHttpRequest object property name
            - `value` is string or regular expression for matching the value of the option
    passed to `XMLHttpRequest.open()` call
- `directive` — defaults to `false` for empty responseText,
  optional argument to set responseText and response of matched XMLHttpRequest's response; possible values:
    - `true` to randomize responseText and response, random alphanumeric string of 10 symbols
    - `emptyObj` to set responseText and response to `{}`
    - `emptyArr` to set responseText and response to `[]`
    - `emptyStr` to set responseText and response to an empty string
    - colon-separated pair `name:value` string value to customize responseText and response data where
        - `name` — only `length` supported for now
        - `value` — single number (e.g. `50`) or range of numbers (e.g. `100-300`), values above 500000 are rejected
    - any other string is treated as **literal text** and returned as the response body as-is
    - `length:` can be combined with literal text in a single directive to
      repeat the text to the specified length, e.g.
      `'length:8000-10000 body ins.adsbygoogle'` or
      `'body ins.adsbygoogle length:8000-10000'`

> Usage with no arguments will log XMLHttpRequest objects to browser console;
> it may be useful for debugging but it is not allowed for prod versions of filter lists.

### Examples

1. Log all XMLHttpRequests

    ```adblock
    example.org#%#//scriptlet('trusted-prevent-xhr')
    ```

1. Prevent XMLHttpRequests for specific url

    ```adblock
    example.org#%#//scriptlet('trusted-prevent-xhr', 'example.org')
    ```

1. Prevent XMLHttpRequests for specific url and set literal response text

    ```adblock
    example.org#%#//scriptlet('trusted-prevent-xhr', 'example.org', '{"blocked":true}')
    ```

1. Prevent XMLHttpRequests for specific url and randomize response text

    ```adblock
    example.org#%#//scriptlet('trusted-prevent-xhr', 'example.org', 'true')
    ```

1. Prevent XMLHttpRequests for specific url and set response to empty array

    ```adblock
    example.org#%#//scriptlet('trusted-prevent-xhr', 'example.org', 'emptyArr')
    ```

1. Prevent XMLHttpRequests and set response with fixed length

    ```adblock
    example.org#%#//scriptlet('trusted-prevent-xhr', 'example.org', 'length:100')
    ```

[Scriptlet source](../src/scriptlets/trusted-prevent-xhr.ts)

* * *

## <a id="trusted-prune-inbound-object"></a> ⚡️ trusted-prune-inbound-object

> Added in v1.9.91.

Removes listed properties from the result of calling specific function (if payload contains `Object`)
and returns to the caller.

Related UBO scriptlet:
https://github.com/gorhill/uBlock/commit/1c9da227d7

### Syntax

```text
example.org#%#//scriptlet('trusted-prune-inbound-object', functionName[, propsToRemove [, obligatoryProps [, stack]]])
```

- `functionName` — required, the name of the function to trap, it must have an object as an argument.
- `propsToRemove` — optional, string of space-separated properties to remove.
- `obligatoryProps` — optional, string of space-separated properties
  which must be all present for the pruning to occur.
- `stack` — optional, string or regular expression that must match the current function call stack trace;
  if regular expression is invalid it will be skipped.

> Note please that you can use wildcard `*` for chain property name,
> e.g. `ad.*.src` instead of `ad.0.src ad.1.src ad.2.src`.

### Examples

1. Removes property `example` from the payload of the Object.getOwnPropertyNames call

    ```adblock
    example.org#%#//scriptlet('trusted-prune-inbound-object', 'Object.getOwnPropertyNames', 'example')
    ```

    Function call:

    ```js
    Object.getOwnPropertyNames({ one: 1, example: true })
    ```

    Input:

    ```json
    {
      "one": 1,
      "example": true
    }
    ```

    Output:

    ```json
    ["one"]
    ```

1. Removes property `ads` from the payload of the Object.keys call

    ```adblock
    example.org#%#//scriptlet('trusted-prune-inbound-object', 'Object.keys', 'ads')
    ```

    Function call:

    ```js
    Object.keys({ one: 1, two: 2, ads: true })
    ```

    Input:

    ```json
    {
      "one": 1,
      "two": 2,
      "ads": true
    }
    ```

    Output:

    ```json
    ["one", "two"]
    ```

1. Removes property `foo.bar` from the payload of the JSON.stringify call

    ```adblock
    example.org#%#//scriptlet('trusted-prune-inbound-object', 'JSON.stringify', 'foo.bar')
    ```

    Function call:

    ```js
    JSON.stringify({ foo: { bar: 1, a: 2 }, b: 3 })
    ```

    Input:

    ```json
    {
      "foo": {
        "bar": 1,
        "a": 2
      },
      "b": 3
    }
    ```

    Output:

    ```json
    {"foo":{"a":2},"b":3}
    ```

1. Removes property `foo.bar` from the payload of the JSON.stringify call if its error stack trace contains `test.js`

    ```adblock
    example.org#%#//scriptlet('trusted-prune-inbound-object', 'JSON.stringify', 'foo.bar', '', 'test.js')
    ```

    Function call:

    ```js
    JSON.stringify({ foo: { bar: 1, a: 2 }, b: 3 })
    ```

    Input:

    ```json
    {
      "foo": {
        "bar": 1,
        "a": 2
      },
      "b": 3
    }
    ```

    Output (if `test.js` in stack):

    ```json
    {"foo":{"a":2},"b":3}
    ```

1. Removes all `slots` properties at any depth during Object.entries call

    ```adblock
    example.org#%#//scriptlet('trusted-prune-inbound-object', 'Object.entries', '*.slots')
    ```

    Function call:

    ```js
    Object.entries({
      ad: { slots: [1, 2], type: "banner" },
      main: { title: "News" }
    })
    ```

    Input:

    ```json
    {
      "ad": {
        "slots": [1, 2],
        "type": "banner"
      },
      "main": {
        "slots": [3, 4],
        "title": "News"
      }
    }
    ```

    Output:

    ```json
    [
      ["ad", { "type": "banner" }],
      ["main", { "title": "News" }]
    ]
    ```

1. Call with only first and third argument will log the current hostname and matched payload at the console

    ```adblock
    example.org#%#//scriptlet('trusted-prune-inbound-object', 'JSON.stringify', '', 'bar', '')
    ```

[Scriptlet source](../src/scriptlets/trusted-prune-inbound-object.js)

* * *

## <a id="trusted-replace-argument"></a> ⚡️ trusted-replace-argument

> Added in v2.2.9.

Replaces a specific argument of a native method with a constant value, JSON parsed value,
or a value derived from a regular expression replacement.

Related UBO scriptlet:
https://github.com/gorhill/ublock/wiki/Resources-Library#trusted-replace-argumentjs-

### Syntax

<!-- markdownlint-disable line-length -->

```text
example.org#%#//scriptlet('trusted-replace-argument', methodPath, [argumentIndex, [argumentValue[, pattern[, stack[, verbose]]]]])
```


- `methodPath` – required, string path to a native method (joined with `.` if needed). The property must be attached to `window`.
- `argumentIndex` – required, string index of the argument to replace (0-based).
- `argumentValue` – required, string value to set for the argument.
  If it starts with `replace:`, it is treated as a replacement pattern in the format `replace:/regex/replacement/`.
  To replace all occurrences of a pattern, the replacement string must include the global flag `g`, like this: `replace:/foo/bar/g`, otherwise only the first occurrence will be replaced.
  If the matched argument is not a string, it is converted to a string before applying the replacement,
  and the argument is modified only when the replacement changes the resulting value;
  otherwise the original value and its type are kept.
  If it starts with `json:`, it is treated as a JSON string to parse and set for the argument. For example, `json:{"key": "value"}` will set the argument to an object `{ key: 'value' }`.
  If it does not start with `replace:` or `json:`, it is treated as a constant value to set for the argument, or as one of the following predefined constants:
    - `undefined`
    - `false`
    - `true`
    - `null`
    - `emptyObj` — empty object
    - `emptyArr` — empty array
    - `noopFunc` — function with empty body
    - `noopCallbackFunc` — function returning noopFunc
    - `trueFunc` — function returning true
    - `falseFunc` — function returning false
    - `throwFunc` — function throwing an error
    - `noopPromiseResolve` — function returning Promise object that is resolved with an empty response
    - `noopPromiseReject` — function returning Promise.reject()
- `pattern` – optional, string or regular expression pattern to match the argument against. If provided, the argument will only be replaced if it matches this pattern.
- `stack` — optional, string or regular expression that must match the current function call stack trace.
- `verbose` — optional, string, if set to `'true'`, logs the method arguments. Defaults to `'false'`.
   It may be useful for debugging but it is not allowed for prod versions of filter lists.


### Examples

1. Set the first argument of `eval` with a constant value `"Replacement"` if the pattern matches:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-argument', 'eval', '0', '"Replacement"', 'Foo bar')
    ```

    For instance, the following call will return `"Replacement"`:

    ```html
    eval('"Foo bar"');
    ```

1. Replace the part `foo` of the first argument of `eval` with a `bar` value if the pattern matches:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-argument', 'eval', '0', 'replace:/foo/bar/', 'Text content foo')
    ```

    For instance, the following call will return `"Text content bar"`:

    ```html
    eval('"Text content foo"');
    ```

1. Replace all occurrences of the first argument of `JSON.parse` with a constant value `"no_ads"` if the pattern matches:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-argument', 'JSON.parse', '0', 'replace:/ads/no_ads/g', 'ads')
    ```

    For instance, the following call:

    ```html
    const jsonString = '{ "ads1": 1, "ads2": 2, "content": "fooBar", "ads3": 3 }';
    const result = JSON.parse(jsonString);
    ```

    will return the object:

    ```json
    {
        no_ads1: 1,
        no_ads2: 2,
        content: 'fooBar',
        no_ads3: 3
    }
    ```

1. Replace the third argument of `Object.defineProperty` with a JSON object `{"value": "disabled"}` if the pattern matches:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-argument', 'Object.defineProperty', '2', 'json:{"value": "disabled"}', 'enabled')
    ```

    For instance, `window.adblock` property for the following call will return `"disabled"`:

    ```html
    Object.defineProperty(window, 'adblock', { value: 'enabled' });
    ```

1. Replace first argument of `MutationObserver` with `noopFunc` if the pattern matches:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-argument', 'MutationObserver', '0', 'noopFunc', 'Adblock')
    ```

    For instance, `callback` function for the following call will be replaced with `noopFunc`:

    ```html
    const callback = () => {
        if(adblock) {
           document.body.innerHTML = 'Adblock detected';
        }
    };
    const observerToPrevent = new MutationObserver(callback);
    ```

<!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-replace-argument.ts)

* * *

## <a id="trusted-replace-fetch-response"></a> ⚡️ trusted-replace-fetch-response

> Added in v1.7.3.

Replaces response text content of `fetch` requests if **all** given parameters match.

### Syntax

```text
example.org#%#//scriptlet('trusted-replace-fetch-response'[, pattern, replacement[, propsToMatch]])
```

- `pattern` — optional, argument for matching contents of responseText that should be replaced.
If set, `replacement` is required. Possible values:
    - `*` to match all text content
    - non-empty string
    - regular expression
  By default only first occurrence is replaced. To replace all occurrences use `g` flag in RegExp - `/pattern/g`.
- `replacement` — optional, should be set if `pattern` is set. String to replace the response text content
  matched by `pattern`. Empty string to remove content. Defaults to empty string.
- `propsToMatch` — optional, string of space-separated properties to match; possible props:
    - string or regular expression for matching the URL passed to fetch call;
      empty string, wildcard `*` or invalid regular expression will match all fetch calls
    - colon-separated pairs `name:value` where
        <!-- markdownlint-disable-next-line line-length -->
        - `name` is [`init` option name](https://developer.mozilla.org/en-US/docs/Web/API/WindowOrWorkerGlobalScope/fetch#parameters)
        - `value` is string or regular expression for matching the value of the option passed to fetch call;
          invalid regular expression will cause any value matching
<!-- markdownlint-disable-next-line line-length -->
- `verbose` — optional, boolean, if set to 'true' will log original and modified text content of fetch responses.

> `verbose` may be useful for debugging but it is not allowed for prod versions of filter lists.

> Usage with no arguments will log fetch calls to browser console;
> it may be useful for debugging but it is not allowed for prod versions of filter lists.

> Scriptlet does nothing if response body can't be converted to text.

### Examples

1. Log all fetch calls

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response')
    ```

1. Replace response text content of fetch requests with specific url

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response', 'adb_detect:true', 'adb_detect:false', 'example.org')
    example.org#%#//scriptlet('trusted-replace-fetch-response', '/#EXT-X-VMAP-AD-BREAK[\s\S]*?/', '#EXT-X-ENDLIST', 'example.org')
    ```

    <!-- markdownlint-enable line-length -->

1. Remove all text content of fetch responses with specific request method

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response', '*', '', 'method:GET')
    ```

1. Replace response text content of fetch requests matching by URL regex and request methods

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response', '/#EXT-X-VMAP-AD-BREAK[\s\S]*?/', '#EXT-X-ENDLIST', '/\.m3u8/ method:/GET|HEAD/')
    ```

    <!-- markdownlint-enable line-length -->

1. Remove text content of all fetch responses for example.com

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response', '*', '', 'example.com')
    ```

1. Replace "foo" text content with "bar" of all fetch responses for example.com and log original and modified text content <!-- markdownlint-disable-line line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response', 'foo', 'bar', 'example.com', 'true')
    ```

1. Replace all "noAds=false" text content with "noAds=true" of all fetch responses for example.com and log original and modified text content <!-- markdownlint-disable-line line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-fetch-response', '/noAds=false/g', 'noAds=true', 'example.com', 'true')
    ```

[Scriptlet source](../src/scriptlets/trusted-replace-fetch-response.js)

* * *

## <a id="trusted-replace-node-text"></a> ⚡️ trusted-replace-node-text

> Added in v1.9.37.

Replaces text in text content of matched DOM nodes.

### Syntax

```text
example.org#%#//scriptlet('trusted-replace-node-text', nodeName, textMatch, pattern, replacement)
```

- `nodeName` — required, string or RegExp, specifies DOM node name from which the text will be removed.
Must target lowercased node names, e.g `div` instead of `DIV`.
- `textMatch` — required, string or RegExp to match against node's text content.
If matched, the `pattern` will be replaced by the `replacement`. Case sensitive.
- `pattern` — required, string or regexp for matching contents of `node.textContent` that should be replaced.
By default only first occurrence is replaced. To replace all occurrences use `g` flag in RegExp - `/pattern/g`.
- `replacement` — required, string to replace text content matched by `pattern`.
- `...extraArgs` — optional, string, if includes 'verbose' will log original and modified text content.

> `verbose` may be useful for debugging but it is not allowed for prod versions of filter lists.

### Examples

1. Replace node's text content:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-node-text', 'div', 'some', 'text', 'other text')
    ```

    ```html
    <!-- before -->
    <div>some text</div>
    <div>text</div>
    <span>some text</span>

    <!-- after -->
    <div>some other text</div>
    <div>text</div>
    <span>some text</span>
    ```

1. Replace node's text content, matching both node name, text and pattern by RegExp:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-node-text', '/[a-z]*[0-9]/', '/s\dme/', '/t\dxt/', 'other text')
    ```

    ```html
    <!-- before -->
    <qrce3>s0me t3xt</qrce3> // this node is going to be matched by both node name and text
    <qrce3>text</qrce3> // this node won't be matched by text content nor text content
    <span>some text</span>

    <!-- after -->
    <qrce3>s0me other text</qrce3> // text content has changed
    <qrce3>text</qrce3>
    <span>some text</span>
    ```

1. Replace all occurrences in node's text content, matching both node name and text:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-node-text', 'p', 'bar', '/a/g', 'x')
    ```

    ```html
    <!-- before -->
    <p>foa bar baz</p> // this node is going to be matched by both node name and text

    <!-- after -->
    <p>fox bxr bxz</p> // text content has changed
    ```

1. Replace node's text content and log original and modified text content:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-node-text', 'div', 'some', 'text', 'other text', 'verbose')
    ```

[Scriptlet source](../src/scriptlets/trusted-replace-node-text.js)

* * *

## <a id="trusted-replace-outbound-text"></a> ⚡️ trusted-replace-outbound-text

> Added in v1.11.1.

Replace the text in the outbound function call.

Related UBO scriptlet:
https://github.com/gorhill/uBlock/commit/21e1ee30ee36c1b9a7a3c9f43ac97e52d8e79661

### Syntax

<!-- markdownlint-disable line-length -->
```text
example.org#%#//scriptlet('trusted-replace-outbound-text', methodPath[, textToReplace[, replacement[, decodeMethod[, stack[, logContent]]]]])
```
<!-- markdownlint-enable line-length -->

- `methodPath` — required, the name of the function to trap, it must have an object as an argument.
  Call with only `methodPath` as an argument will log all text content of the specified function to console,
  but only if function call returns a string, otherwise it will log information that content is not a string.
- `textToReplace` — optional, string or regular expression which should be replaced.
  By default it's set to `''`. If it's not set to other value and `logContent` is set, it will log the original content.
  If it is an invalid regular expression, the rule is not applied.
- `replacement` — optional, string which replace the matched text.
  By default it's set to '', so matched content will removed.
- `decodeMethod` — optional, string which specifies the method used to decode the content.
  For now supported value is 'base64'. By default it's set to `''` and no decoding is performed.
  If it's set and `logContent` is also set and `textToReplace` and `replacement` are not set,
  then it will log the decoded content.
- `stack` — optional, string or regular expression that must match the current function call stack trace.
  If it is an invalid regular expression, the rule is not applied.
- `logContent` — optional, if set to any value, the original and modified content will be logged.
  By default it's set to '' and no content will be logged.

> Logging content may be useful for debugging but it is not allowed for prod versions of filter lists.

### Examples

<!-- markdownlint-disable line-length -->

1. Replace `foo` with 'bar' from the payload of the atob call:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-outbound-text', 'atob', 'foo', 'bar')
    ```

    For instance, the following call will return `bar`

    ```html
    const text = btoa('foo');
    atob(text);
    ```

1. Replace `disable_ads:false` with 'disable_ads:true' from the payload of the `Array.prototype.join` if content is encoded in base64:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-outbound-text', 'Array.prototype.join', 'disable_ads:false', 'disable_ads:true', 'base64')
    ```

    For instance, the following call will return `ZGlzYWJsZV9hZHM6dHJ1ZQ==` which is `'disable_ads:true'` after decoding

    ```html
    const arrayBase64 = ['ZGlzYWJsZV9h','ZHM6ZmFsc2U=']; // `ZGlzYWJsZV9hZHM6ZmFsc2U=` after decoding is `disable_ads:false`
    arrayBase64.join('');
    ```

1. Replace `"loadAds":true` with `"loadAds":false` from the payload of the JSON.stringify if the stack trace contains `testStackFunction`:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-outbound-text', 'JSON.stringify', '"loadAds":true', '"loadAds":false', '', 'testStackFunction')
    ```

    For instance, the following call will return `'{"loadAds":false,"content":"bar"}'`

    ```html
    const testStackFunction = () => JSON.stringify({ loadAds: true, content: 'bar' });
    testStackFunction();
    ```

1. Call with `decodeMethod` and `logContent` arguments will log original and decoded text content of the specified function:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-outbound-text', 'Array.prototype.join', '', '', 'base64', '', 'true')
    ```

1. Call with only first argument will log text content of the specified function:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-outbound-text', 'atob')
    ```

1. Call with `logContent` argument will log original and modified text content of the specified function:

    ```adblock
    example.org#%#//scriptlet('trusted-replace-outbound-text', 'atob', 'foo', 'bar', '', '', 'true')
    ```

<!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-replace-outbound-text.ts)

* * *

## <a id="trusted-replace-xhr-response"></a> ⚡️ trusted-replace-xhr-response

> Added in v1.7.3.

Replaces response content of `xhr` requests if **all** given parameters match.

### Syntax

```text
example.org#%#//scriptlet('trusted-replace-xhr-response'[, pattern, replacement[, propsToMatch]])
```

- `pattern` — optional, argument for matching contents of responseText that should be replaced.
  If set, `replacement` is required. Possible values:
    - `*` to match all text content
    - non-empty string
    - regular expression
  By default only first occurrence is replaced. To replace all occurrences use `g` flag in RegExp - `/pattern/g`.
- `replacement` — optional, should be set if `pattern` is set. String to replace matched content with.
  Empty string to remove content.
- `propsToMatch` — optional, string of space-separated properties to match for extra condition; possible props:
    - string or regular expression for matching the URL passed to `XMLHttpRequest.open()` call;
    - colon-separated pairs `name:value` where
        - `name` — string or regular expression for matching XMLHttpRequest property name
        - `value` — string or regular expression for matching the value of the option
          passed to `XMLHttpRequest.open()` call
- `verbose` — optional, boolean, if set to 'true' will log original and modified text content of XMLHttpRequests.

> `verbose` may be useful for debugging but it is not allowed for prod versions of filter lists.

> Usage with no arguments will log XMLHttpRequest objects to browser console;
> it may be useful for debugging but it is not allowed for prod versions of filter lists.

### Examples

1. Log all XMLHttpRequests

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response')
    ```

1. Replace text content of XMLHttpRequests with specific url

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response', 'adb_detect:true', 'adb_detect:false', 'example.org')
    example.org#%#//scriptlet('trusted-replace-xhr-response', '/#EXT-X-VMAP-AD-BREAK[\s\S]*?/', '#EXT-X-ENDLIST', 'example.org')
    ```

    <!-- markdownlint-enable line-length -->

1. Remove all text content of XMLHttpRequests with specific request method

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response', '*', '', 'method:GET')
    ```

1. Replace text content of XMLHttpRequests matching by URL regex and request methods

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response', '/#EXT-X-VMAP-AD-BREAK[\s\S]*?/', '#EXT-X-ENDLIST', '/\.m3u8/ method:/GET|HEAD/')
    ```

   <!-- markdownlint-enable line-length -->

1. Remove all text content of all XMLHttpRequests for example.com

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response', '*', '', 'example.com')
    ```

1. Replace "foo" text content with "bar" of all XMLHttpRequests for example.com and log original and modified text content <!-- markdownlint-disable-line line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response', 'foo', 'bar', 'example.com', 'true')
    ```

1. Replace all "noAds=false" text content with "noAds=true" of all XMLHttpRequests for example.com and log original and modified text content <!-- markdownlint-disable-line line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-replace-xhr-response', '/noAds=false/g', 'noAds=true', 'example.com', 'true')
    ```

[Scriptlet source](../src/scriptlets/trusted-replace-xhr-response.js)

* * *

## <a id="trusted-set-attr"></a> ⚡️ trusted-set-attr

> Added in v1.10.1.

Sets attribute with arbitrary value on the specified elements. This scriptlet runs once when the page loads
and after that on DOM tree changes.

### Syntax

```text
example.org#%#//scriptlet('trusted-set-attr', selector, attr[, value])
```

- `selector` — required, CSS selector, specifies DOM nodes to set attributes on
- `attr` — required, attribute to be set
- `value` — optional, the value to assign to the attribute, defaults to ''.

### Examples

1. Set attribute by selector

    ```adblock
    example.org#%#//scriptlet('trusted-set-attr', 'div > a.class', 'test-attribute', '[true, true]')
    ```

    ```html
    <!-- before -->
    <div>
        <a>Another text</a>
        <a class="class">Some text</a>
    </div>

    <!-- after -->
    <div>
        <a>Another text</a>
        <a class="class" test-attribute="[true, true]">Some text</a>
    </div>
    ```

1. Set attribute without value

    ```adblock
    example.org#%#//scriptlet('trusted-set-attr', 'a.class', 'test-attribute')
    ```

    ```html
    <!-- before -->
    <a class="class">Some text</div>

    <!-- after -->
    <a class="class" test-attribute>Some text</div>
    ```

1. Set attribute value to `MTIzNTY=`

    ```adblock
    example.org#%#//scriptlet('trusted-set-attr', 'a.class', 'test-attribute', 'MTIzNTY=')
    ```

    ```html
    <!-- before -->
    <a class="class">Some text</div>

    <!-- after -->
    <a class="class" test-attribute="MTIzNTY=">Some text</div>
    ```

1. Set attribute value to `{ playback: false }`

    ```adblock
    example.org#%#//scriptlet('trusted-set-attr', 'a.class', 'test-attribute', '{ playback: false }')
    ```

    ```html
    <!-- before -->
    <a class="class">Some text</div>

    <!-- after -->
    <a class="class" test-attribute="{ playback: false }">Some text</div>
    ```

[Scriptlet source](../src/scriptlets/trusted-set-attr.js)

* * *

## <a id="trusted-set-constant"></a> ⚡️ trusted-set-constant

> Added in v1.8.2.

Creates a constant property and assigns it a specified value.

> Actually, it's not a constant. Please note, that it can be rewritten with a value of a different type.

> If empty object is present in chain it will be trapped until chain leftovers appear.

> Use [set-constant](./about-scriptlets.md#set-constant) to set predefined values and functions.

### Syntax

```text
example.org#%#//scriptlet('trusted-set-constant', property, value[, stack])
```

- `property` — required, path to a property (joined with `.` if needed). The property must be attached to `window`.
- `value` — required, an arbitrary value to be set; value type is being inferred from the argument,
  e.g '500' will be set as number; simple strings that do not match
  other types are automatically set as strings, e.g 'yes', 'no', 'allow';
  to set string type value that looks like other types,
  wrap argument into another pair of quotes, e.g. `'"500"'` for a string;
- `stack` — optional, string or regular expression that must match the current function call stack trace;
  if regular expression is invalid it will be skipped

### Examples

1. Set property values of different types

    ```adblock
    ! Set string value wrapping argument into another pair of quotes
    example.org#%#//scriptlet('trusted-set-constant', 'click_r', '"null"')

    ✔ window.click_r === 'null'
    ✔ typeof window.click_r === 'string'

    ! Set inferred null value
    example.org#%#//scriptlet('trusted-set-constant', 'click_r', 'null')

    ✔ window.click_r === null
    ✔ typeof window.click_r === 'object'

    ! Set number type value
    example.org#%#//scriptlet('trusted-set-constant', 'click_r', '48')

    ✔ window.click_r === 48
    ✔ typeof window.click_r === 'number'

    ! Set array or object as property value, argument should be a JSON string
    example.org#%#//scriptlet('trusted-set-constant', 'click_r', '[1,"string"]')
    example.org#%#//scriptlet('trusted-set-constant', 'click_r', '{"aaa":123,"bbb":{"ccc":"string"}}')

    ! Set simple string value without quotes
    example.org#%#//scriptlet('trusted-set-constant', 'test', 'no')

    ✔ window.test === 'no'
    ✔ typeof window.test === 'string'
    ```

1. Use script stack matching to set value

    ```adblock
    ! `document.first` will return `1` if the method is related to `checking.js`
    example.org#%#//scriptlet('trusted-set-constant', 'document.first', '1', 'checking.js')

    ✔ document.first === 1  // if the condition described above is met
    ```

[Scriptlet source](../src/scriptlets/trusted-set-constant.js)

* * *

## <a id="trusted-set-cookie-reload"></a> ⚡️ trusted-set-cookie-reload

> Added in v1.7.10.

Sets a cookie with arbitrary name and value,
and with optional ability to offset cookie attribute 'expires', set path
and set domain.
Also reloads the current page after the cookie setting.
If reloading option is not needed, use the [`trusted-set-cookie` scriptlet](#trusted-set-cookie).

### Syntax

```text
example.org#%#//scriptlet('trusted-set-cookie-reload', name, value[, offsetExpiresSec[, path[, domain]]])
```

- `name` — required, cookie name to be set
- `value` — required, cookie value. Possible values:
    - arbitrary value
    - empty string for no value
    - `$now$` keyword for setting current time in ms, e.g 1667915146503
    - `$currentDate$` keyword for setting current time as string, e.g 'Tue Nov 08 2022 13:53:19 GMT+0300'
    - `$currentISODate$` keyword for setting current date in the date time string format,
      e.g '2022-11-08T13:53:19.650Z'
    - value with keywords listed above used as a part of it,
      e.g `{"count":1,"firstTime":$now$}`; more than one keyword can be used
- `offsetExpiresSec` — optional, offset from current time in seconds, after which cookie should expire;
  defaults to no offset. Possible values:
    - positive integer in seconds
    - `1year` keyword for setting expiration date to one year
    - `1day` keyword for setting expiration date to one day
- `path` — optional, argument for setting cookie path, defaults to `/`; possible values:
    - `/` — root path
    - `none` — to set no path at all, so the browser uses its default path, i.e. the directory of the page
- `domain` — optional, cookie domain, if not set the cookie is set without a domain,
             i.e. only for the host of the page and not for its subdomains,
             if the origin of the page does not contain the domain, the cookie will not be set

  For either supported path value, a `__Host-` cookie uses Path `/` and stays on the page's host:
  a supplied domain is only checked against the origin and is not set on such a cookie.

> Note that the scriptlet does not encode cookie names and values.
> As a result, if a cookie's name or value includes `;`,
> the scriptlet will not set the cookie since this may cause the cookie to break.

### Examples

1. Set cookie and reload the page after it

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'accept')
    ```

1. Set cookie with `new Date().getTime()` value and reload the page after it

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', '$now$')
    ```

1. Set cookie with keywords used as a part of the value and reload the page after it

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', '{"count":1,"firstTime":$now$}')
    ```

1. Set cookie which will expire in 3 days and reload the page after it

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'accept', '259200')
    ```

1. Set cookie which will expire in one year and reload the page after it

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'accept', '1year')
    ```

1. Set cookie with no 'expire' and no path, reload the page after it

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'decline', '', 'none')
    ```

1. Set cookie with domain

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie-reload', 'cmpconsent', 'decline', '', 'none', 'example.org')
    ```

[Scriptlet source](../src/scriptlets/trusted-set-cookie-reload.js)

* * *

## <a id="trusted-set-cookie"></a> ⚡️ trusted-set-cookie

> Added in v1.7.3.

Sets a cookie with arbitrary name and value,
and with optional ability to offset cookie attribute 'expires', set path
and set domain.

### Syntax

```text
example.org#%#//scriptlet('trusted-set-cookie', name, value[, offsetExpiresSec[, path[, domain]]])
```

- `name` — required, cookie name to be set
- `value` — required, cookie value. Possible values:
    - arbitrary value
    - empty string for no value
    - `$now$` keyword for setting current time in ms, e.g 1667915146503
    - `$currentDate$` keyword for setting current time as string, e.g 'Tue Nov 08 2022 13:53:19 GMT+0300'
    - `$currentISODate$` keyword for setting current date in the date time string format,
      e.g '2022-11-08T13:53:19.650Z'
    - value with keywords listed above used as a part of it,
      e.g `{"count":1,"firstTime":$now$}`; more than one keyword can be used
- `offsetExpiresSec` — optional, offset from current time in seconds, after which cookie should expire;
  defaults to no offset. Possible values:
    - positive integer in seconds
    - `1year` keyword for setting expiration date to one year
    - `1day` keyword for setting expiration date to one day
- `path` — optional, argument for setting cookie path, defaults to `/`; possible values:
    - `/` — root path
     - `none` — to set no path at all, so the browser uses its default path, i.e. the directory of the page
 - `domain` — optional, cookie domain, if not set the cookie is set without a domain,
              i.e. only for the host of the page and not for its subdomains,
              if the origin of the page does not contain the domain, the cookie will not be set
 
   For either supported path value, a `__Host-` cookie uses Path `/` and stays on the page's host:
   a supplied domain is only checked against the origin and is not set on such a cookie.

> Note that the scriptlet does not encode cookie names and values.
> As a result, if a cookie's name or value includes `;`,
> the scriptlet will not set the cookie since this may cause the cookie to break.

### Examples

1. Set cookie

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', 'accept')
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', '1-accept_1')
    ```

1. Set cookie with `new Date().getTime()` value

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', '$now$')
    ```

1. Set cookie with keywords used as a part of the value

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', '{"count":1,"firstTime":$now$}')
    ```

1. Set cookie which will expire in 3 days

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', 'accept', '259200')
    ```

1. Set cookie which will expire in one year

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', 'accept', '1year')
    ```

1. Set cookie with no path

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', 'decline', '', 'none')
	```

1. Set cookie with domain

    ```adblock
    example.org#%#//scriptlet('trusted-set-cookie', 'cmpconsent', 'decline', '', 'none', 'example.org')
    ```

[Scriptlet source](../src/scriptlets/trusted-set-cookie.js)

* * *

## <a id="trusted-set-local-storage-item"></a> ⚡️ trusted-set-local-storage-item

> Added in v1.7.3.

Adds item with arbitrary key and value to localStorage object, or updates the value of the key if it already exists.
Scriptlet won't set item if storage is full.

### Syntax

```adblock
example.com#%#//scriptlet('trusted-set-local-storage-item', 'key', 'value')
```

- `key` — required, key name to be set.
- `value` — required, key value; possible values:
    - arbitrary value
    - `$now$` keyword for setting current time in ms, corresponds to `Date.now()` and `(new Date).getTime()` calls
    - `$currentDate$` keyword for setting string representation of the current date and time,
      corresponds to `Date()` and `(new Date).toString()` calls
    - `$currentISODate$` keyword for setting current date in the date time string format,
      corresponds to `(new Date).toISOString()` call, e.g '2022-11-08T13:53:19.650Z'

> Keywords listed above can be used as a part of the value as well,
> and more than one keyword can be used in it, e.g `'{"count":1,"firstTime":$now$}'`.

### Examples

1. Set local storage item

    ```adblock
    example.org#%#//scriptlet('trusted-set-local-storage-item', 'player.live.current.mute', 'false')

    example.org#%#//scriptlet('trusted-set-local-storage-item', 'COOKIE_CONSENTS', '{"preferences":3,"flag":false}')

    example.org#%#//scriptlet('trusted-set-local-storage-item', 'providers', '[16364,88364]')

    example.org#%#//scriptlet('trusted-set-local-storage-item', 'providers', '{"providers":[123,456],"consent":"all"}')
    ```

1. Set item with current time since unix epoch in ms

    ```adblock
    example.org#%#//scriptlet('trusted-set-local-storage-item', 'player.live.current.play', '$now$')
    ```

1. Set item with current date, e.g 'Tue Nov 08 2022 13:53:19 GMT+0300'

    ```adblock
    example.org#%#//scriptlet('trusted-set-local-storage-item', 'player.live.current.play', '$currentDate$')
    ```

1. Set item with keywords used as a part of the value

    ```adblock
    example.org#%#//scriptlet('trusted-set-local-storage-item', 'storage_item', '{"count":1,"firstTime":$now$}')
    ```

1. Set item without value

    ```adblock
    example.org#%#//scriptlet('trusted-set-local-storage-item', 'ppu_main_none', '')
    ```

[Scriptlet source](../src/scriptlets/trusted-set-local-storage-item.js)

* * *

## <a id="trusted-set-session-storage-item"></a> ⚡️ trusted-set-session-storage-item

> Added in v1.11.16.

Adds item with arbitrary key and value to sessionStorage object, or updates the value of the key if it already exists.
Scriptlet won't set item if storage is full.

### Syntax

```adblock
example.com#%#//scriptlet('trusted-set-session-storage-item', 'key', 'value')
```

- `key` — required, key name to be set.
- `value` — required, key value; possible values:
    - arbitrary value
    - `$now$` keyword for setting current time in ms, corresponds to `Date.now()` and `(new Date).getTime()` calls
    - `$currentDate$` keyword for setting string representation of the current date and time,
      corresponds to `Date()` and `(new Date).toString()` calls
    - `$currentISODate$` keyword for setting current date in the date time string format,
      corresponds to `(new Date).toISOString()` call, e.g '2022-11-08T13:53:19.650Z'

> Keywords listed above can be used as a part of the value as well,
> and more than one keyword can be used in it, e.g `'{"count":1,"firstTime":$now$}'`.

### Examples

1. Set session storage item

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-set-session-storage-item', 'player.live.current.mute', 'false')

    example.org#%#//scriptlet('trusted-set-session-storage-item', 'COOKIE_CONSENTS', '{"preferences":3,"flag":false}')

    example.org#%#//scriptlet('trusted-set-session-storage-item', 'providers', '[16364,88364]')

    example.org#%#//scriptlet('trusted-set-session-storage-item', 'providers', '{"providers":[123,456],"consent":"all"}')
    ```

    <!-- markdownlint-enable line-length -->

1. Set item with current time since unix epoch in ms

    ```adblock
    example.org#%#//scriptlet('trusted-set-session-storage-item', 'player.live.current.play', '$now$')
    ```

1. Set item with current date, e.g 'Tue Nov 08 2022 13:53:19 GMT+0300'

    ```adblock
    example.org#%#//scriptlet('trusted-set-session-storage-item', 'player.live.current.play', '$currentDate$')
    ```

1. Set item with keywords used as a part of the value

    ```adblock
    example.org#%#//scriptlet('trusted-set-session-storage-item', 'storage_item', '{"count":1,"firstTime":$now$}')
    ```

1. Set item without value

    ```adblock
    example.org#%#//scriptlet('trusted-set-session-storage-item', 'ppu_main_none', '')
    ```

[Scriptlet source](../src/scriptlets/trusted-set-session-storage-item.ts)

* * *

## <a id="trusted-suppress-native-method"></a> ⚡️ trusted-suppress-native-method

> Added in v1.10.25.

Prevents a call of a given native method, matching the call by incoming arguments.

### Syntax

```text
example.org#%#//scriptlet('trusted-suppress-native-method', methodPath, signatureStr[, how[, stack]])
```

<!-- markdownlint-disable line-length -->

- `methodPath` – required, string path to a native method (joined with `.` if needed). The property must be attached to `window`.
- `signatureStr` –  required, string of `|`-separated argument matchers.
Supported value types with corresponding matchers:

    - string – exact string, part of the string or regexp pattern. Empty string `""` to match an empty string. Regexp patterns inside object matchers are not supported.
    - number, boolean, null, undefined – exact value,

    - object – partial of the object with the values as mentioned above, i.e by another object, that includes property names and values to be matched,
    - array – partial of the array with the values to be included in the incoming array, without considering the order of values.

To ignore specific argument, explicitly use whitespace as a matcher, e.g `' | |{"prop":"val"}'` to skip matching first and second arguments.

<!-- markdownlint-enable line-length -->

- `how` – optional, string, one of the following:
    - `abort` – default, aborts the call by throwing an error,
    - `prevent` – replaces the method call with the call of an empty function.
- `stack` — optional, string or regular expression that must match the current function call stack trace.

### Examples
<!-- markdownlint-disable-next-line line-length -->
1. Prevent `localStorage.setItem('test-key', 'test-value')` call matching first argument by regexp pattern and the second one by substring:

    ```adblock
    example.org#%#//scriptlet('trusted-suppress-native-method', 'localStorage.setItem', '/key/|"value"', 'prevent')
    ```

1. Abort `obj.hasOwnProperty('test')` call matching the first argument:

    ```adblock
    example.org#%#//scriptlet('trusted-suppress-native-method', 'Object.prototype.hasOwnProperty', '"test"')
    ```

1. Prevent `Node.prototype.appendChild` call on element with the id `test-id` by object matcher:

    ```adblock
    example.org#%#//scriptlet('trusted-suppress-native-method', 'Node.prototype.appendChild', '{"id":"str"}', 'prevent')
    ```

1. Abort all `document.querySelectorAll` calls with `div` as the first argument:

    ```adblock
    example.org#%#//scriptlet('trusted-suppress-native-method', 'Document.prototype.querySelectorAll', '"div"')
    ```

1. Abort `Array.prototype.concat([1, 'str', true, null])` calls by matching array argument contents:

    ```adblock
    example.org#%#//scriptlet('trusted-suppress-native-method', 'Array.prototype.concat', '[1, "str", true]')
    ```

1. Use `stack` argument to match by the call, while also matching the second argument:

    <!-- markdownlint-disable line-length -->

    ```adblock
    example.org#%#//scriptlet('trusted-suppress-native-method', 'sessionStorage.setItem', ' |"item-value"', 'abort', 'someFuncName')
    ```

    <!-- markdownlint-enable line-length -->

[Scriptlet source](../src/scriptlets/trusted-suppress-native-method.ts)

* * *

