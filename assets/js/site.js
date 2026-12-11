(function () {
    'use strict';
    var NAV = [
        ['Início', 'index.html'],
        ['Sobre', 'sobre.html'],
        ['Projetos', 'projetos.html'],
        ['Atividades', 'atividades.html'],
        ['Equipamentos', 'equipamentos.html', [['Equipamentos', 'equipamentos.html'], ['Links Úteis', 'links-uteis.html']]],
        ['Eventos', 'noticias.html'],
        ['Contato', 'contato.html']
    ];
    // Conteúdo de exemplo: [título, descrição, etiqueta/categoria, ícone]
    var DATA = {
        activities: [
            ['Placeholder 1', 'Descrição do Placeholder 1.', 'Placeholder 1', '📐'],
            ['Placeholder 2', 'Descrição do Placeholder 2.', 'Placeholder 2', '🖨️'],
            ['Placeholder 3', 'Descrição do Placeholder 3.', 'Placeholder 1', '🤖'],
            ['Placeholder 4', 'Descrição do Placeholder 4.', 'Placeholder 2', '🔥'],
            ['Placeholder 5', 'Descrição do Placeholder 5.', 'Placeholder 1', '🛠️'],
            ['Placeholder 6', 'Descrição do Placeholder 6.', 'Placeholder 3', '⭐']
        ],
        news: [
            ['Placeholder 1', 'Descrição do Placeholder 1.', '12/06/2025', '📰'],
            ['Placeholder 2', 'Descrição do Placeholder 2.', '05/06/2025', '🏆'],
            ['Placeholder 3', 'Descrição do Placeholder 3.', '28/05/2025', '📅']
        ]
    };
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
    var page = location.pathname.split('/').pop() || 'index.html';
    function getRequestedUID() {
        var uid = new URLSearchParams(location.search).get('uid');
        return uid && uid.trim() ? uid.trim() : '';
    }
    var root = document.documentElement;
    var PRISMIC_API = 'https://bgzzld2u.cdn.prismic.io/api/v2';
    var prismicRequests = {};
    var modelModuleRequests = {};
    var modelBlobUrls = [];
    var production3MFModuleRequest = null;
    var modelViewerModuleRequest = null;
    var siteScript = document.currentScript;
    var production3MFParserUrl = siteScript && siteScript.src
        ? new URL('three-mf-production-parser.js', siteScript.src).href
        : new URL('assets/js/three-mf-production-parser.js', location.href).href;

    window.addEventListener('pagehide', function () {
        modelBlobUrls.forEach(function (url) { URL.revokeObjectURL(url); });
        modelBlobUrls = [];
    });

    function fetchJson(url) {
        return fetch(url, { headers: { Accept: 'application/json' } }).then(function (response) {
            if (!response.ok) throw new Error('Prismic respondeu com status ' + response.status + '.');
            return response.json();
        });
    }

    function fetchPrismicDocuments(type) {
        if (!prismicRequests[type]) {
            prismicRequests[type] = fetchJson(PRISMIC_API).then(function (api) {
                var master = api.refs && api.refs.filter(function (ref) { return ref.isMasterRef; })[0];
                var action = api.forms && api.forms.everything && api.forms.everything.action;
                if (!master || !action) throw new Error('A API do Prismic não forneceu uma referência publicada ou um endpoint de busca.');

                var searchUrl = new URL(action);
                var apiOrigin = new URL(PRISMIC_API).origin;
                if (searchUrl.origin !== apiOrigin) throw new Error('O endpoint de busca do Prismic não é confiável.');
                searchUrl.searchParams.set('ref', master.ref);
                searchUrl.searchParams.append('q', '[[at(document.type, "' + type + '")]]');
                searchUrl.searchParams.set('pageSize', '100');

                function loadPage(url, documents) {
                    var pageUrl = new URL(url, PRISMIC_API);
                    if (pageUrl.origin !== apiOrigin) throw new Error('A paginação do Prismic apontou para um domínio inesperado.');
                    return fetchJson(pageUrl.href).then(function (result) {
                        Array.prototype.push.apply(documents, result.results || []);
                        return result.next_page ? loadPage(result.next_page, documents) : documents;
                    });
                }

                return loadPage(searchUrl.href, []);
            }).catch(function (error) {
                delete prismicRequests[type];
                throw error;
            });
        }
        return prismicRequests[type];
    }

    function makeNode(tag, className, text) {
        var element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined && text !== null) element.textContent = text;
        return element;
    }

    function safeHttpUrl(value) {
        if (typeof value !== 'string' || !value) return '';
        try {
            var url = new URL(value, location.href);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
        } catch (error) {
            return '';
        }
    }

    function modelFileExtension(url) {
        try {
            return new URL(url).pathname.split('.').pop().toLowerCase();
        } catch (error) {
            return '';
        }
    }

    function resolveModelFetchUrl(url) {
        try {
            var parsed = new URL(url, location.href);
            var prismicPath = '/bgzzld2u/';
            var host = parsed.hostname.toLowerCase();
            if ((host !== 'prismic-io.s3.amazonaws.com' && host !== 'bgzzld2u.cdn.prismic.io')
                || parsed.protocol !== 'https:' || parsed.pathname.indexOf(prismicPath) !== 0) return url;
            var path = parsed.pathname.slice(prismicPath.length).split('/').map(function (segment) {
                try {
                    return decodeURIComponent(segment);
                } catch (error) {
                    return segment;
                }
            }).join('/');
            return '/api/prismic-media?path=' + encodeURIComponent(path);
        } catch (error) {
            return url;
        }
    }

    function loadModelModules(extension) {
        var key = extension === 'stl' ? 'stl' : '3mf';
        if (!modelModuleRequests[key]) {
            var packageUrl = 'https://cdn.jsdelivr.net/npm/three@0.170.0';
            var threeUrl = packageUrl + '/+esm';
            var loaderUrl = packageUrl + '/examples/jsm/loaders/' + (key === 'stl' ? 'STLLoader' : '3MFLoader') + '.js/+esm';
            modelModuleRequests[key] = Promise.all([
                import(threeUrl),
                import(loaderUrl),
                import(packageUrl + '/examples/jsm/exporters/GLTFExporter.js/+esm')
            ]).then(function (modules) {
                return { THREE: modules[0], Loader: modules[1][key === 'stl' ? 'STLLoader' : 'ThreeMFLoader'], GLTFExporter: modules[2].GLTFExporter };
            }).catch(function (error) {
                delete modelModuleRequests[key];
                throw error;
            });
        }
        return modelModuleRequests[key];
    }

    function exportModelAsGlb(scene, GLTFExporter) {
        return new Promise(function (resolve, reject) {
            new GLTFExporter().parse(scene, resolve, reject, { binary: true });
        });
    }

    function setModelStatus(status, message, hidden) {
        status.textContent = message;
        status.hidden = hidden;
    }

    function loadModelViewerElement() {
        if (!window.customElements) return Promise.reject(new Error('Este navegador não oferece suporte a visualização 3D.'));
        if (window.customElements.get('model-viewer')) return Promise.resolve();
        if (!modelViewerModuleRequest) {
            modelViewerModuleRequest = new Promise(function (resolve, reject) {
                var main = document.getElementById('main');
                var source = main && safeHttpUrl(main.getAttribute('data-model-viewer-src'));
                if (!source) {
                    reject(new Error('Não foi possível localizar o módulo do visualizador 3D.'));
                    return;
                }
                var script = document.createElement('script');
                script.type = 'module';
                script.src = source;
                script.onload = function () {
                    window.customElements.whenDefined('model-viewer').then(resolve, reject);
                };
                script.onerror = function () {
                    reject(new Error('Não foi possível carregar o módulo do visualizador 3D.'));
                };
                document.head.appendChild(script);
            }).catch(function (error) {
                modelViewerModuleRequest = null;
                throw error;
            });
        }
        return modelViewerModuleRequest;
    }

    function loadProduction3MFModules() {
        if (!production3MFModuleRequest) {
            production3MFModuleRequest = Promise.all([
                import('https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm'),
                import(production3MFParserUrl)
            ]).then(function (modules) {
                return { unzipSync: modules[0].unzipSync, parseProduction3MF: modules[1].parseProduction3MF };
            }).catch(function (error) {
                production3MFModuleRequest = null;
                throw error;
            });
        }
        return production3MFModuleRequest;
    }

    function hasRenderableMesh(object) {
        if (!object || typeof object.traverse !== 'function') return false;
        var found = false;
        object.traverse(function (child) {
            if (child.isMesh && child.geometry && child.geometry.getAttribute('position')
                && child.geometry.getAttribute('position').count > 0) found = true;
        });
        return found;
    }

    function loadProduction3MFFallback(url, modules, primaryError) {
        return fetch(url).then(function (response) {
            if (!response.ok) throw new Error('O proxy respondeu com status ' + response.status + '.');
            return response.arrayBuffer();
        }).then(function (arrayBuffer) {
            return loadProduction3MFModules().then(function (fallbackModules) {
                return fallbackModules.parseProduction3MF(arrayBuffer, modules.THREE, fallbackModules.unzipSync);
            });
        }).catch(function (fallbackError) {
            if (primaryError) {
                throw new Error('ThreeMFLoader falhou (' + primaryError.message + ') e o parser Production Extension também falhou (' + fallbackError.message + ').');
            }
            throw fallbackError;
        });
    }

    function load3MF(loader, url, modules) {
        return loader.loadAsync(url).then(function (loaded) {
            if (hasRenderableMesh(loaded)) return loaded;
            var emptyModelError = new Error('ThreeMFLoader não encontrou malhas renderizáveis.');
            console.warn(emptyModelError.message, 'Tentando parser Production Extension.');
            return loadProduction3MFFallback(url, modules, emptyModelError);
        }, function (error) {
            console.warn('ThreeMFLoader não conseguiu interpretar o arquivo. Tentando parser Production Extension.', error);
            return loadProduction3MFFallback(url, modules, error);
        });
    }

    function watchModelViewer(viewer, status, onLoad, onError) {
        viewer.addEventListener('load', function () {
            setModelStatus(status, '', true);
            onLoad();
        });
        viewer.addEventListener('error', function (event) {
            console.error('O model-viewer não conseguiu renderizar o modelo 3D.', event.detail || event);
            onError('Não foi possível exibir o modelo 3D. Você ainda pode baixar o arquivo original.');
        });
    }

    function prepareModelViewer(url, extension, viewer) {
        var fetchUrl = resolveModelFetchUrl(url);
        if (extension !== 'stl' && extension !== '3mf') {
            viewer.setAttribute('src', fetchUrl);
            return Promise.resolve();
        }

        return loadModelModules(extension).then(function (modules) {
            var THREE = modules.THREE;
            var loader = new modules.Loader();
            var load = extension === '3mf' ? load3MF(loader, fetchUrl, modules) : loader.loadAsync(fetchUrl);
            return load.then(function (loaded) {
                var model;
                if (extension === 'stl') {
                    if (!loaded.attributes.normal) loaded.computeVertexNormals();
                    model = new THREE.Mesh(loaded, new THREE.MeshStandardMaterial({
                        color: 0xc5cbd3,
                        roughness: 0.68,
                        metalness: 0.08,
                        side: THREE.DoubleSide
                    }));
                } else {
                    model = loaded;
                }

                var bounds = new THREE.Box3().setFromObject(model);
                var center = bounds.getCenter(new THREE.Vector3());
                var size = bounds.getSize(new THREE.Vector3());
                var largestDimension = Math.max(size.x, size.y, size.z);
                if (!Number.isFinite(largestDimension) || largestDimension <= 0) {
                    throw new Error('O modelo não possui dimensões válidas.');
                }
                model.position.sub(center);
                var normalizedModel = new THREE.Group();
                normalizedModel.add(model);
                normalizedModel.scale.setScalar(1.5 / largestDimension);
                var normalizedScene = new THREE.Scene();
                normalizedScene.add(normalizedModel);
                return exportModelAsGlb(normalizedScene, modules.GLTFExporter);
            });
        }).then(function (glb) {
            if (!(glb instanceof ArrayBuffer) || glb.byteLength === 0) {
                throw new Error('O conversor não retornou um arquivo GLB válido.');
            }
            var blobUrl = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
            modelBlobUrls.push(blobUrl);
            viewer.setAttribute('src', blobUrl);
        });
    }

    function imageElement(image) {
        var url = image && safeHttpUrl(image.url);
        if (!url) return null;
        var element = makeNode('img', 'ph');
        element.src = url;
        element.alt = image.alt || '';
        element.loading = 'lazy';
        element.style.objectFit = 'cover';
        if (image.dimensions) {
            element.width = Number(image.dimensions.width) || 0;
            element.height = Number(image.dimensions.height) || 0;
        }
        return element;
    }

    function equipmentMedia(image, placeholder) {
        var media = makeNode('div', 'equipment-media');
        var imageElementNode = imageElement(image);
        if (imageElementNode) {
            imageElementNode.classList.add('equipment-media-image');
            imageElementNode.style.objectFit = 'contain';
            media.appendChild(imageElementNode);
        } else if (placeholder) {
            media.appendChild(makeNode('div', 'ph equipment-media-placeholder', placeholder));
        }
        return media;
    }

    function renderEquipmentCard(equipment) {
        var data = equipment.data || {};
        var title = data.nome || equipment.uid || 'Equipamento';
        var card = makeNode('a', 'card');
        card.href = 'equipamentos.html?uid=' + encodeURIComponent(equipment.uid);
        card.setAttribute('aria-label', 'Abrir equipamento: ' + title);
        card.style.color = 'inherit';
        card.style.textDecoration = 'none';
        if (equipment.uid) card.setAttribute('data-uid', equipment.uid);
        card.appendChild(equipmentMedia(data.imagem, '🖨️'));

        var body = makeNode('div', 'card-b');
        body.appendChild(makeNode('h3', null, title));
        if (data.resumo) body.appendChild(makeNode('p', null, data.resumo));
        body.appendChild(makeNode('span', 'tag', data.categoria || 'Outros'));
        card.appendChild(body);
        return card;
    }

    function renderEquipmentDetail(box, equipment) {
        if (!equipment) {
            renderDetailError(
                box,
                'Equipamento não encontrado',
                'Este equipamento não está publicado ou o endereço está incorreto.',
                'equipamentos.html',
                '← Todos os equipamentos'
            );
            return;
        }
        var data = equipment.data || {};
        var title = data.nome || equipment.uid || 'Equipamento';
        var summary = data.resumo || '';
        setHero(title, summary);
        if (!summary) {
            var heroSummary = document.querySelector('.hero p');
            if (heroSummary) heroSummary.textContent = '';
        }
        box.innerHTML = '';
        var back = makeNode('a', 'btn btn-outline-primary detail-back', '← Todos os equipamentos');
        back.href = 'equipamentos.html';
        box.appendChild(back);

        var grid = makeNode('div', 'grid project-detail-grid');
        var card = makeNode('article', 'card project-detail-card');
        card.appendChild(equipmentMedia(data.imagem, '🖨️'));
        var body = makeNode('div', 'card-b');
        body.appendChild(makeNode('h2', null, title));
        if (data.categoria) body.appendChild(makeNode('span', 'tag', data.categoria));
        if (data.resumo) body.appendChild(makeNode('p', null, data.resumo));
        var description = makeNode('div');
        appendRichText(description, data.descricao);
        body.appendChild(description);
        card.appendChild(body);
        grid.appendChild(card);
        box.appendChild(grid);
    }

    function renderEquipment(box, equipment) {
        var uid = getRequestedUID();
        if (uid) {
            renderEquipmentDetail(box, equipment.filter(function (item) { return item.uid === uid; })[0]);
            return;
        }

        equipment.sort(function (a, b) {
            var aOrder = a.data && typeof a.data.ordem === 'number' && Number.isFinite(a.data.ordem) ? a.data.ordem : Infinity;
            var bOrder = b.data && typeof b.data.ordem === 'number' && Number.isFinite(b.data.ordem) ? b.data.ordem : Infinity;
            if (aOrder !== bOrder) return aOrder < bOrder ? -1 : 1;
            var aName = (a.data && a.data.nome) || a.uid || '';
            var bName = (b.data && b.data.nome) || b.uid || '';
            return aName.localeCompare(bName, 'pt-BR');
        });

        if (!equipment.length) {
            setVisibleMessage(box, 'Ainda não há equipamentos publicados no Prismic.');
            return;
        }

        var categoryValues = [];
        equipment.forEach(function (item) {
            var category = item.data && item.data.categoria || 'Outros';
            if (categoryValues.indexOf(category) === -1) categoryValues.push(category);
        });
        var categories = ['Todos'].concat(categoryValues);
        var chips = box.dataset.filter && categoryValues.length > 1
            ? '<div class="chips" role="group" aria-label="Filtrar por categoria de equipamento">' +
                categories.map(function (category, index) {
                    return '<button type="button" class="chip" aria-pressed="' + (index === 0) + '">' + esc(category) + '</button>';
                }).join('') + '</div>'
            : '';
        box.innerHTML = chips + '<div class="grid"></div><p class="sr" role="status"></p>';
        var grid = box.querySelector('.grid');
        var status = box.querySelector('[role=status]');

        function draw(category) {
            var list = equipment.filter(function (item) {
                var itemCategory = item.data && item.data.categoria || 'Outros';
                return category === 'Todos' || itemCategory === category;
            });
            grid.innerHTML = '';
            list.forEach(function (item) { grid.appendChild(renderEquipmentCard(item)); });
            status.textContent = list.length + ' equipamento(s)';
        }

        box.querySelectorAll('.chip').forEach(function (button) {
            button.addEventListener('click', function () {
                box.querySelectorAll('.chip').forEach(function (chip) {
                    chip.setAttribute('aria-pressed', chip === button);
                });
                draw(button.textContent);
            });
        });
        draw('Todos');
    }

    function formatDate(value) {
        if (!value) return '';
        var date = new Date(value);
        return isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(date);
    }

    function eventDate(value) {
        if (!value) return null;
        var date = new Date(value);
        if (isNaN(date.getTime())) return null;
        var options = { timeZone: 'America/Sao_Paulo' };
        return {
            date: date,
            day: new Intl.DateTimeFormat('pt-BR', Object.assign({ day: '2-digit' }, options)).format(date),
            month: new Intl.DateTimeFormat('pt-BR', Object.assign({ month: 'short' }, options)).format(date).replace('.', '').toUpperCase(),
            full: new Intl.DateTimeFormat('pt-BR', Object.assign({ dateStyle: 'full', timeStyle: 'short' }, options)).format(date)
        };
    }

    function richTextToPlainText(blocks) {
        return (blocks || []).map(function (block) { return block.text || ''; }).join(' ').trim();
    }

    function appendSpannedText(element, block) {
        var text = block.text || '';
        var spans = (block.spans || []).filter(function (span) {
            return typeof span.start === 'number' && typeof span.end === 'number' && span.end > span.start;
        });
        var boundaries = [0, text.length];
        spans.forEach(function (span) { boundaries.push(span.start, span.end); });
        boundaries = boundaries.map(function (point) { return Math.max(0, Math.min(text.length, point)); })
            .filter(function (point, index, list) { return list.indexOf(point) === index; })
            .sort(function (a, b) { return a - b; });

        for (var i = 0; i < boundaries.length - 1; i++) {
            var start = boundaries[i], end = boundaries[i + 1];
            if (start === end) continue;
            var active = spans.filter(function (span) { return span.start <= start && span.end >= end; });
            var content = document.createTextNode(text.slice(start, end));
            for (var j = active.length - 1; j >= 0; j--) {
                var span = active[j], wrapper = null;
                if (span.type === 'strong') wrapper = document.createElement('strong');
                else if (span.type === 'em') wrapper = document.createElement('em');
                else if (span.type === 'hyperlink') {
                    var href = safeHttpUrl(span.data && span.data.url);
                    if (href) {
                        wrapper = makeNode('a');
                        wrapper.href = href;
                        wrapper.target = '_blank';
                        wrapper.rel = 'noopener noreferrer';
                    }
                }
                if (wrapper) {
                    wrapper.appendChild(content);
                    content = wrapper;
                }
            }
            element.appendChild(content);
        }
    }

    function appendRichText(parent, blocks) {
        var currentList = null;
        (blocks || []).forEach(function (block) {
            if (block.type === 'image') {
                currentList = null;
                var image = imageElement(block);
                if (image) parent.appendChild(image);
                return;
            }

            var listTag = block.type === 'list-item' ? 'ul' : block.type === 'o-list-item' ? 'ol' : '';
            if (listTag) {
                if (!currentList || currentList.tagName.toLowerCase() !== listTag) {
                    currentList = document.createElement(listTag);
                    parent.appendChild(currentList);
                }
                var item = document.createElement('li');
                appendSpannedText(item, block);
                currentList.appendChild(item);
                return;
            }

            currentList = null;
            var tags = { paragraph: 'p', heading1: 'h1', heading2: 'h2', heading3: 'h3', heading4: 'h4', heading5: 'h5', heading6: 'h6', preformatted: 'pre' };
            if (block.type === 'embed') {
                var embedUrl = safeHttpUrl(block.oembed && (block.oembed.embed_url || block.oembed.url));
                if (embedUrl) {
                    var embedLink = makeNode('a', null, block.oembed.title || embedUrl);
                    embedLink.href = embedUrl;
                    embedLink.target = '_blank';
                    embedLink.rel = 'noopener noreferrer';
                    parent.appendChild(embedLink);
                }
                return;
            }
            var tag = tags[block.type];
            if (!tag) return;
            var element = document.createElement(tag);
            if (block.type === 'preformatted') element.textContent = block.text || '';
            else appendSpannedText(element, block);
            parent.appendChild(element);
        });
    }

    function setHero(title, description) {
        var hero = document.querySelector('.hero');
        if (!hero) return;
        var heading = hero.querySelector('h1');
        var summary = hero.querySelector('p');
        if (heading) heading.textContent = title;
        if (summary && description) summary.textContent = description;
    }

    function setVisibleMessage(container, message, role) {
        container.innerHTML = '';
        var paragraph = makeNode('p', null, message);
        paragraph.setAttribute('role', role || 'status');
        container.appendChild(paragraph);
    }

    function renderDetailError(container, heading, message, backHref, backText) {
        container.innerHTML = '';
        container.appendChild(makeNode('h2', 'detail-error-heading', heading));
        var alert = makeNode('div', 'alert alert-warning prismic-detail-error');
        var paragraph = makeNode('p', null, message);
        paragraph.setAttribute('role', 'alert');
        alert.appendChild(paragraph);
        container.appendChild(alert);
        var back = makeNode('a', 'btn btn-outline-primary', backText);
        back.href = backHref;
        container.appendChild(back);
    }

    function showEventLoading(list) {
        list.innerHTML = '';
        var item = makeNode('li', 'event-detail-loading');
        var message = makeNode('p', null, 'Carregando evento...');
        message.setAttribute('role', 'status');
        item.appendChild(message);
        list.appendChild(item);
    }

    function renderProjectCard(project) {
        var title = project.data.titulo || project.uid || 'Projeto';
        var area = project.data.area_tecnica || 'Outros';
        var card = makeNode('a', 'card');
        card.href = 'projetos.html?uid=' + encodeURIComponent(project.uid);
        card.setAttribute('aria-label', 'Abrir projeto: ' + title);
        card.style.color = 'inherit';
        card.style.textDecoration = 'none';
        var image = imageElement(project.data.imagem_capa);
        card.appendChild(image || makeNode('div', 'ph', '🧩'));
        var body = makeNode('div', 'card-b');
        body.appendChild(makeNode('h3', null, title));
        if (project.data.resumo) body.appendChild(makeNode('p', null, project.data.resumo));
        var date = formatDate(project.data.data_publicacao);
        if (date) body.appendChild(makeNode('small', null, date));
        body.appendChild(makeNode('span', 'tag', area));
        card.appendChild(body);
        return card;
    }

    function renderProjectDetail(box, project) {
        if (!project) {
            renderDetailError(
                box,
                'Projeto não encontrado',
                'Este projeto não está publicado ou o endereço está incorreto.',
                'projetos.html',
                '← Todos os projetos'
            );
            return;
        }
        var data = project.data;
        var title = data.titulo || project.uid || 'Projeto';
        setHero(title, data.resumo || '');
        box.innerHTML = '';
        var back = makeNode('a', 'btn btn-outline-primary detail-back', '← Todos os projetos');
        back.href = 'projetos.html';
        box.appendChild(back);

        var grid = makeNode('div', 'grid project-detail-grid');
        var card = makeNode('article', 'card project-detail-card');
        var image = imageElement(data.imagem_capa);
        if (image) card.appendChild(image);
        var body = makeNode('div', 'card-b');
        body.appendChild(makeNode('h2', null, title));
        if (data.area_tecnica) body.appendChild(makeNode('span', 'tag', data.area_tecnica));
        if (data.resumo) body.appendChild(makeNode('p', null, data.resumo));
        var date = formatDate(data.data_publicacao);
        if (date) body.appendChild(makeNode('p', null, 'Publicado em ' + date));
        if (data.participantes) body.appendChild(makeNode('p', null, 'Participantes: ' + data.participantes));
        var content = makeNode('div');
        appendRichText(content, data.conteudo);
        body.appendChild(content);

        var modelLink = data.modelo_3d;
        var modelUrl = modelLink && safeHttpUrl(modelLink.url);
        if (modelUrl) {
            var modelSection = makeNode('section', 'project-model');
            modelSection.setAttribute('aria-labelledby', 'project-model-heading');
            var modelHeading = makeNode('h3', null, 'Visualização 3D');
            modelHeading.id = 'project-model-heading';
            modelSection.appendChild(modelHeading);
            var stage = makeNode('div', 'project-model-stage');
            var viewer = makeNode('model-viewer', 'project-model-viewer');
            viewer.setAttribute('alt', 'Modelo 3D do projeto ' + title);
            viewer.setAttribute('camera-controls', '');
            viewer.setAttribute('touch-action', 'pan-y');
            viewer.setAttribute('auto-rotate', '');
            viewer.setAttribute('loading', 'lazy');
            var poster = data.imagem_capa && safeHttpUrl(data.imagem_capa.url);
            if (poster) viewer.setAttribute('poster', poster);
            viewer.hidden = true;

            var launcher = makeNode('div', 'project-model-launcher');
            if (poster) {
                var cover = makeNode('img', 'project-model-cover');
                cover.src = poster;
                cover.alt = '';
                cover.setAttribute('aria-hidden', 'true');
                launcher.appendChild(cover);
            }
            var launchContent = makeNode('div', 'project-model-launch-content');
            launchContent.appendChild(makeNode('span', 'project-model-icon', '3D'));
            launchContent.appendChild(makeNode('p', 'project-model-description', 'Visualização interativa 3D • clique para carregar'));
            var modelStatus = makeNode('p', 'project-model-status');
            modelStatus.setAttribute('role', 'status');
            modelStatus.hidden = true;
            launchContent.appendChild(modelStatus);
            var loadButton = makeNode('button', 'btn btn-primary project-model-load', 'Visualizar em 3D');
            loadButton.type = 'button';
            launchContent.appendChild(loadButton);
            var retryButton = makeNode('button', 'btn btn-outline-primary project-model-retry', 'Tentar novamente');
            retryButton.type = 'button';
            retryButton.hidden = true;
            launchContent.appendChild(retryButton);
            launcher.appendChild(launchContent);

            function showModelError(message, error) {
                if (error) console.error('Não foi possível preparar o modelo 3D.', error);
                stage.classList.remove('is-loading');
                stage.classList.add('has-error');
                stage.setAttribute('aria-busy', 'false');
                viewer.hidden = true;
                loadButton.disabled = false;
                loadButton.hidden = true;
                loadButton.textContent = 'Visualizar em 3D';
                retryButton.disabled = false;
                retryButton.hidden = false;
                setModelStatus(modelStatus, message, false);
            }

            function showModelReady() {
                stage.classList.remove('is-loading', 'has-error');
                stage.setAttribute('aria-busy', 'false');
                launcher.hidden = true;
                viewer.hidden = false;
            }

            function startModelLoad() {
                if (stage.classList.contains('is-loading')) return;
                stage.classList.remove('has-error');
                stage.classList.add('is-loading');
                stage.setAttribute('aria-busy', 'true');
                launcher.hidden = false;
                viewer.hidden = false;
                viewer.removeAttribute('src');
                loadButton.disabled = true;
                loadButton.hidden = false;
                loadButton.textContent = 'Carregando...';
                retryButton.disabled = true;
                retryButton.hidden = true;
                setModelStatus(modelStatus, 'Baixando e preparando modelo 3D...', false);
                loadModelViewerElement()
                    .then(function () { return prepareModelViewer(modelUrl, modelFileExtension(modelUrl), viewer); })
                    .catch(function (error) {
                        showModelError('Não foi possível carregar o modelo 3D. Você ainda pode baixar o arquivo original.', error);
                    });
            }

            loadButton.addEventListener('click', startModelLoad);
            retryButton.addEventListener('click', startModelLoad);
            watchModelViewer(viewer, modelStatus, showModelReady, showModelError);
            stage.appendChild(viewer);
            stage.appendChild(launcher);
            modelSection.appendChild(stage);
            body.appendChild(modelSection);
        } else if (modelLink && modelLink.url) {
            console.error('O link do modelo 3D do projeto não é uma URL HTTP(S) válida.');
        }

        var downloadLink = data.arquivo_download && safeHttpUrl(data.arquivo_download.url);
        var downloadUrl = downloadLink || modelUrl;
        if (downloadUrl) {
            var download = makeNode('a', 'btn btn-primary', downloadLink ? 'Baixar arquivos' : 'Baixar modelo 3D');
            download.href = downloadUrl;
            download.setAttribute('download', '');
            download.setAttribute('aria-label', download.textContent + ': ' + title);
            body.appendChild(download);
        } else if (data.arquivo_download && data.arquivo_download.url) {
            console.error('O link de download do projeto não é uma URL HTTP(S) válida.');
        }

        card.appendChild(body);
        grid.appendChild(card);
        box.appendChild(grid);
    }

    function renderProjects(box, projects) {
        var uid = getRequestedUID();
        if (uid) {
            renderProjectDetail(box, projects.filter(function (project) { return project.uid === uid; })[0]);
            return;
        }

        projects.sort(function (a, b) { return (b.data.data_publicacao || '').localeCompare(a.data.data_publicacao || ''); });
        var categories = ['Todos'];
        projects.forEach(function (project) {
            var category = project.data.area_tecnica || 'Outros';
            if (categories.indexOf(category) === -1) categories.push(category);
        });
        var chips = box.dataset.filter ? '<div class="chips" role="group" aria-label="Filtrar por área técnica">' + categories.map(function (category, index) {
            return '<button type="button" class="chip" aria-pressed="' + (index === 0) + '">' + esc(category) + '</button>';
        }).join('') + '</div>' : '';
        box.innerHTML = chips + '<div class="grid"></div><p class="sr" role="status"></p>';
        var grid = box.querySelector('.grid');
        var status = box.querySelector('[role=status]');
        var limit = +box.dataset.limit || projects.length;
        function draw(category) {
            var filtered = projects.filter(function (project) { return category === 'Todos' || (project.data.area_tecnica || 'Outros') === category; }).slice(0, limit);
            grid.innerHTML = '';
            filtered.forEach(function (project) { grid.appendChild(renderProjectCard(project)); });
            status.textContent = filtered.length + ' projeto(s)';
        }
        box.querySelectorAll('.chip').forEach(function (button) {
            button.addEventListener('click', function () {
                box.querySelectorAll('.chip').forEach(function (chip) { chip.setAttribute('aria-pressed', chip === button); });
                draw(button.textContent);
            });
        });
        if (!projects.length) setVisibleMessage(box, 'Ainda não há projetos publicados no Prismic.');
        else draw('Todos');
    }

    function eventListItem(event) {
        var data = event.data;
        var date = eventDate(data.data_evento);
        var item = makeNode('li');
        var dateElement = makeNode('div', 'd');
        dateElement.appendChild(document.createTextNode(date ? date.day : '—'));
        if (date) dateElement.appendChild(makeNode('small', null, date.month));
        item.appendChild(dateElement);

        var details = makeNode('div');
        var strong = makeNode('strong');
        var title = data.titulo || event.uid || 'Evento';
        var link = makeNode('a', null, title);
        link.href = 'noticias.html?uid=' + encodeURIComponent(event.uid);
        link.style.color = 'inherit';
        strong.appendChild(link);
        details.appendChild(strong);
        details.appendChild(document.createElement('br'));
        var summary = [date && date.full, data.local, richTextToPlainText(data.descricao)].filter(Boolean).join(' • ');
        details.appendChild(makeNode('small', null, summary));
        item.appendChild(details);
        return item;
    }

    function renderEventDetail(list, event) {
        var section = list.closest('.sec');
        var container = list.closest('.container');
        if (section) section.classList.add('is-detail-ready');
        if (!event) {
            renderDetailError(
                container,
                'Evento não encontrado',
                'Este evento não está publicado ou o endereço está incorreto.',
                'noticias.html',
                '← Todos os eventos'
            );
            return;
        }

        var data = event.data || {};
        var date = eventDate(data.data_evento);
        var title = data.titulo || event.uid || 'Evento';
        container.innerHTML = '';
        var back = makeNode('a', 'btn btn-outline-primary detail-back', '← Todos os eventos');
        back.href = 'noticias.html';
        container.appendChild(back);

        var grid = makeNode('div', 'grid project-detail-grid');
        var card = makeNode('article', 'card project-detail-card event-detail-card');
        var image = imageElement(data.imagem_capa);
        if (image) {
            image.classList.add('event-detail-image');
            card.appendChild(image);
        }
        var body = makeNode('div', 'card-b');
        body.appendChild(makeNode('h2', null, title));
        if (date) body.appendChild(makeNode('p', null, date.full));
        if (data.local) body.appendChild(makeNode('p', null, 'Local: ' + data.local));
        var description = makeNode('div');
        appendRichText(description, data.descricao);
        body.appendChild(description);

        var registrationUrl = data.link_inscricao && safeHttpUrl(data.link_inscricao.url);
        if (registrationUrl) {
            var registration = makeNode('a', 'btn btn-primary', 'Inscreva-se');
            registration.href = registrationUrl;
            registration.target = '_blank';
            registration.rel = 'noopener noreferrer';
            body.appendChild(registration);
        }
        card.appendChild(body);
        grid.appendChild(card);
        container.appendChild(grid);
    }

    function loadProjects(box) {
        var uid = getRequestedUID();
        setVisibleMessage(box, uid ? 'Carregando projeto...' : 'Carregando projetos...');
        fetchPrismicDocuments('projeto').then(function (projects) {
            renderProjects(box, projects);
        }).catch(function (error) {
            console.error('Erro ao carregar projetos do Prismic.', error);
            if (uid) {
                renderDetailError(box, 'Projeto indisponível', 'Não foi possível carregar este projeto agora. Tente novamente mais tarde.', 'projetos.html', '← Todos os projetos');
            } else {
                setHero('Projetos indisponíveis', 'Não foi possível carregar os projetos agora.');
                setVisibleMessage(box, 'Não foi possível carregar os projetos. Tente novamente mais tarde.', 'alert');
            }
        });
    }

    function loadEquipment(box) {
        var uid = getRequestedUID();
        setVisibleMessage(box, uid ? 'Carregando equipamento...' : 'Carregando equipamentos...');
        fetchPrismicDocuments('equipamento').then(function (equipment) {
            renderEquipment(box, equipment);
        }).catch(function (error) {
            console.error('Erro ao carregar equipamentos do Prismic.', error);
            if (uid) {
                renderDetailError(box, 'Equipamento indisponível', 'Não foi possível carregar este equipamento agora. Tente novamente mais tarde.', 'equipamentos.html', '← Todos os equipamentos');
            } else {
                setHero('Equipamentos indisponíveis', 'Não foi possível carregar os equipamentos agora.');
                setVisibleMessage(box, 'Não foi possível carregar os equipamentos. Tente novamente mais tarde.', 'alert');
            }
        });
    }

    function loadEvents(list) {
        var uid = getRequestedUID();
        var section = list.closest('.sec');
        if (uid) {
            showEventLoading(list);
        } else {
            setVisibleMessage(list, 'Carregando eventos...');
        }
        fetchPrismicDocuments('evento').then(function (events) {
            if (uid) {
                renderEventDetail(list, events.filter(function (event) { return event.uid === uid; })[0]);
                return;
            }
            events.sort(function (a, b) { return (a.data.data_evento || '').localeCompare(b.data.data_evento || ''); });
            list.innerHTML = '';
            if (!events.length) {
                var empty = makeNode('li');
                empty.appendChild(makeNode('div', 'd', '—'));
                empty.appendChild(makeNode('div', null, 'Ainda não há eventos publicados no Prismic.'));
                list.appendChild(empty);
                return;
            }
            events.forEach(function (event) { list.appendChild(eventListItem(event)); });
        }).catch(function (error) {
            console.error('Erro ao carregar eventos do Prismic.', error);
            if (uid) {
                if (section) section.classList.add('is-detail-ready');
                renderDetailError(
                    list.closest('.container'),
                    'Evento indisponível',
                    'Não foi possível carregar este evento agora. Tente novamente mais tarde.',
                    'noticias.html',
                    '← Todos os eventos'
                );
            } else {
                setHero('Eventos indisponíveis', 'Não foi possível carregar os eventos agora.');
                setVisibleMessage(list, 'Não foi possível carregar os eventos. Tente novamente mais tarde.', 'alert');
            }
        });
    }

    // Preferências de aparência
    var colorScheme = window.matchMedia('(prefers-color-scheme: dark)');
    var themeMode = 'system';
    try {
        var storedMode = localStorage.getItem('theme-mode');
        themeMode = ['system', 'light', 'dark', 'contrast'].indexOf(storedMode) !== -1 ? storedMode : (localStorage.getItem('hc') === '1' ? 'contrast' : localStorage.getItem('dark') === '1' ? 'dark' : 'system');
    } catch (e) { }
    function applyTheme() {
        var dark = themeMode === 'dark' || (themeMode === 'system' && colorScheme.matches);
        if (dark) root.setAttribute('data-theme', 'dark');
        else root.removeAttribute('data-theme');
        if (themeMode === 'contrast') root.setAttribute('data-contrast', 'hc');
        else root.removeAttribute('data-contrast');
    }
    function setThemeMode(mode) {
        themeMode = mode;
        applyTheme();
        try { localStorage.setItem('theme-mode', mode); } catch (e) { }
    }
    applyTheme();
    var onColorSchemeChange = function () { if (themeMode === 'system') applyTheme(); };
    if (colorScheme.addEventListener) colorScheme.addEventListener('change', onColorSchemeChange);
    else colorScheme.addListener(onColorSchemeChange);

    // Cabeçalho e rodapé
    var logo = '<span class="brand-logos"><img class="brand-logo brand-logo-maker" src="assets/logo_maker.png" alt="Espaço Maker"><img class="brand-logo brand-logo-pixel" src="assets/logo.png" alt="Pixel-3D"></span>';
    var footerLogo = '<img class="brand-logo" src="assets/logo.png" alt="Pixel-3D">';
    var h = document.getElementById('site-header');
    if (h) {
        h.className = 'site-header';
        h.innerHTML = '<div class="container bar"><a class="brand" href="index.html" aria-label="Pixel-3D, página inicial">' + logo + '</a>' +
            '<button class="menu-btn" type="button" aria-expanded="false" aria-controls="nav">Menu</button>' +
            '<nav id="nav" aria-label="Principal"><ul>' + NAV.map(function (n) {
                var hasChildren = !!n[2];
                var childIsCurrent = hasChildren && n[2].some(function (child) { return child[1] === page; });
                var className = hasChildren ? ' class="nav-dropdown' + (childIsCurrent ? ' is-current-section' : '') + '"' : '';
                var link = '<a href="' + n[1] + '"' + (!hasChildren && n[1] === page ? ' aria-current="page"' : '') + '>' +
                    n[0] + (hasChildren ? '<span class="nav-caret" aria-hidden="true">▾</span>' : '') + '</a>';
                if (!hasChildren) return '<li' + className + '>' + link + '</li>';
                var submenu = '<ul class="nav-dropdown-menu" aria-label="Links de Equipamentos">' + n[2].map(function (child) {
                    var current = child[1] === page;
                    return '<li><a href="' + child[1] + '"' + (current ? ' aria-current="page"' : '') + '>' + child[0] + '</a></li>';
                }).join('') + '</ul>';
                return '<li' + className + '>' + link + submenu + '</li>';
            }).join('') + '</ul></nav>' +
            '<div class="appearance"><button class="icon-btn appearance-toggle" type="button" id="appearance-toggle" aria-label="Preferências de aparência" aria-haspopup="true" aria-expanded="false" aria-controls="appearance-menu">◐ <span class="sr">Aparência</span></button>' +
            '<div class="appearance-menu" id="appearance-menu" role="radiogroup" aria-label="Tema do site" hidden>' +
            '<button type="button" role="radio" data-mode="system">◉ <span>Seguir sistema</span></button>' +
            '<button type="button" role="radio" data-mode="light">☀ <span>Tema claro</span></button>' +
            '<button type="button" role="radio" data-mode="dark">☾ <span>Tema escuro</span></button>' +
            '<button type="button" role="radio" data-mode="contrast">◐ <span>Alto contraste</span></button></div></div></div>';
        var nav = h.querySelector('nav'), mb = h.querySelector('.menu-btn');
        mb.addEventListener('click', function () { var o = nav.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });
        document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { nav.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); mb.focus(); } });
        var appearanceToggle = h.querySelector('#appearance-toggle');
        var appearanceMenu = h.querySelector('#appearance-menu');
        var modeButtons = appearanceMenu.querySelectorAll('[data-mode]');
        function updateAppearanceMenu() {
            modeButtons.forEach(function (button) { button.setAttribute('aria-checked', button.dataset.mode === themeMode); });
        }
        function closeAppearanceMenu(returnFocus) {
            appearanceMenu.hidden = true;
            appearanceToggle.setAttribute('aria-expanded', 'false');
            if (returnFocus) appearanceToggle.focus();
        }
        appearanceToggle.addEventListener('click', function () {
            var open = appearanceMenu.hidden;
            appearanceMenu.hidden = !open;
            appearanceToggle.setAttribute('aria-expanded', open);
            if (open) appearanceMenu.querySelector('[aria-checked="true"]').focus();
        });
        modeButtons.forEach(function (button) {
            button.addEventListener('click', function () {
                setThemeMode(button.dataset.mode);
                updateAppearanceMenu();
                closeAppearanceMenu(true);
            });
        });
        document.addEventListener('click', function (e) {
            if (!appearanceMenu.hidden && !h.querySelector('.appearance').contains(e.target)) closeAppearanceMenu(false);
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && !appearanceMenu.hidden) closeAppearanceMenu(true);
        });
        updateAppearanceMenu();
    }
    var f = document.getElementById('site-footer');
    if (f) {
        f.className = 'site-footer';
        f.innerHTML = '<div class="container foot"><strong class="footer-brand">' + footerLogo + '</strong>' +
            '<ul class="soc"><li><a href="https://www.instagram.com/pixel.mch/" target="_blank" rel="noopener noreferrer" aria-label="Instagram do Pixel-3D (abre em nova aba)"><img class="instagram-logo" src="assets/logo_insta.png" alt="" width="24" height="24"></a></li></ul>' +
            '<small>Inovação • Educação • Tecnologia<br>© ' + new Date().getFullYear() + ' Pixel-3D — IFSULDEMINAS Campus Machado</small></div>';
    }

    var backToTop = document.createElement('button');
    backToTop.className = 'back-to-top';
    backToTop.type = 'button';
    backToTop.setAttribute('aria-label', 'Voltar ao topo');
    backToTop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 19V5m-7 7 7-7 7 7"/></svg>';
    backToTop.setAttribute('aria-hidden', 'true');
    backToTop.tabIndex = -1;
    document.body.appendChild(backToTop);
    function updateBackToTop() {
        var visible = window.scrollY >= 400;
        backToTop.classList.toggle('is-visible', visible);
        backToTop.setAttribute('aria-hidden', !visible);
        backToTop.tabIndex = visible ? 0 : -1;
    }
    window.addEventListener('scroll', updateBackToTop, { passive: true });
    backToTop.addEventListener('click', function () {
        window.scrollTo({
            top: 0,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
        });
    });

    // Grades de cards com filtro
    document.querySelectorAll('[data-grid]').forEach(function (box) {
        if (box.dataset.grid === 'projects') {
            loadProjects(box);
            return;
        }
        if (box.dataset.grid === 'equipment') {
            loadEquipment(box);
            return;
        }
        var items = DATA[box.dataset.grid] || [], limit = +box.dataset.limit || items.length;
        var cats = ['Todos'].concat(items.map(function (i) { return i[2]; }).filter(function (c, k, a) { return a.indexOf(c) === k; }));
        var chips = box.dataset.filter ? '<div class="chips" role="group" aria-label="Filtrar por categoria">' + cats.map(function (c, k) { return '<button type="button" class="chip" aria-pressed="' + (k === 0) + '">' + esc(c) + '</button>'; }).join('') + '</div>' : '';
        box.innerHTML = chips + '<div class="grid"></div><p class="sr" role="status"></p>';
        var grid = box.querySelector('.grid'), st = box.querySelector('[role=status]');
        function draw(cat) {
            var list = items.filter(function (i) { return cat === 'Todos' || i[2] === cat; }).slice(0, limit);
            grid.innerHTML = list.map(function (i) { return '<article class="card"><div class="ph" aria-hidden="true">' + i[3] + '</div><div class="card-b"><h3>' + esc(i[0]) + '</h3><p>' + esc(i[1]) + '</p><span class="tag">' + esc(i[2]) + '</span></div></article>'; }).join('');
            st.textContent = list.length + ' resultado(s)';
        }
        box.querySelectorAll('.chip').forEach(function (b) { b.addEventListener('click', function () { box.querySelectorAll('.chip').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); draw(b.textContent); }); });
        draw('Todos');
    });

    var eventList = document.querySelector('.events');
    if (eventList) loadEvents(eventList);

    // Formulário de contato (abre o e-mail do usuário; não há servidor)
    var form = document.getElementById('contact-form');
    if (form) form.addEventListener('submit', function (e) {
        e.preventDefault();
        var d = new FormData(form);
        location.href = 'mailto:herbert.faria@ifsuldeminas.edu.br?subject=' + encodeURIComponent('[Pixel-3D] ' + d.get('assunto')) +
            '&body=' + encodeURIComponent(d.get('mensagem') + '\n\n' + d.get('nome') + ' <' + d.get('email') + '>');
    });
})();
