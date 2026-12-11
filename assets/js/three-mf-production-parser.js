function childElements(parent, name) {
    if (!parent) return [];
    return Array.prototype.filter.call(parent.children || [], function (element) {
        return element.localName.toLowerCase() === name;
    });
}

function firstChild(parent, name) {
    return childElements(parent, name)[0] || null;
}

function getAttribute(element, name) {
    if (element.hasAttribute(name)) return element.getAttribute(name);
    for (var index = 0; index < element.attributes.length; index++) {
        var attribute = element.attributes[index];
        if (attribute.localName === name) return attribute.value;
    }
    return '';
}

function normalizeArchivePath(path) {
    var segments = [];
    path.replace(/\\/g, '/').split('/').forEach(function (segment) {
        if (!segment || segment === '.') return;
        if (segment === '..') {
            segments.pop();
            return;
        }
        segments.push(segment);
    });
    return segments.join('/');
}

function resolveModelPath(currentPath, referencePath) {
    if (!referencePath) return currentPath;
    var path = referencePath.replace(/\\/g, '/').split('/').map(function (segment) {
        try {
            return decodeURIComponent(segment);
        } catch (error) {
            return segment;
        }
    }).join('/');
    if (path.charAt(0) === '/') return normalizeArchivePath(path);
    var currentDirectory = currentPath.slice(0, currentPath.lastIndexOf('/') + 1);
    return normalizeArchivePath(currentDirectory + path);
}

function numericAttribute(element, name) {
    var value = element.getAttribute(name);
    return value === null || value.trim() === '' ? NaN : Number(value);
}

function parseTransform(THREE, value) {
    if (!value) return null;
    var values = value.trim().split(/\s+/).map(Number);
    if (values.length !== 12 || values.some(function (number) { return !Number.isFinite(number); })) {
        throw new Error('Invalid 3MF transformation matrix.');
    }
    return new THREE.Matrix4().set(
        values[0], values[3], values[6], values[9],
        values[1], values[4], values[7], values[10],
        values[2], values[5], values[8], values[11],
        0, 0, 0, 1
    );
}

function applyTransform(THREE, object, element) {
    var matrix = parseTransform(THREE, getAttribute(element, 'transform'));
    if (matrix) object.applyMatrix4(matrix);
}

function createMesh(THREE, meshElement, material) {
    var verticesElement = firstChild(meshElement, 'vertices');
    var trianglesElement = firstChild(meshElement, 'triangles');
    var vertices = childElements(verticesElement, 'vertex').map(function (vertex) {
        return ['x', 'y', 'z'].map(function (axis) { return numericAttribute(vertex, axis); });
    });
    var triangles = childElements(trianglesElement, 'triangle').map(function (triangle) {
        return ['v1', 'v2', 'v3'].map(function (index) { return numericAttribute(triangle, index); });
    });

    if (!vertices.length || !triangles.length
        || vertices.some(function (vertex) { return vertex.some(function (coordinate) { return !Number.isFinite(coordinate); }); })
        || triangles.some(function (triangle) {
            return triangle.some(function (index) { return !Number.isInteger(index) || index < 0 || index >= vertices.length; });
        })) {
        return null;
    }

    var positions = [];
    vertices.forEach(function (vertex) { positions.push(vertex[0], vertex[1], vertex[2]); });
    var indices = [];
    triangles.forEach(function (triangle) { indices.push(triangle[0], triangle[1], triangle[2]); });

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, material);
}

export function parseProduction3MF(arrayBuffer, THREE, unzipSync) {
    var archive = unzipSync(new Uint8Array(arrayBuffer));
    var decoder = new TextDecoder();
    var parser = new DOMParser();
    var modelRecords = Object.create(null);
    var modelFiles = Object.create(null);
    Object.keys(archive).forEach(function (path) {
        if (/\.model$/i.test(path)) modelFiles[normalizeArchivePath(path)] = archive[path];
    });
    var modelPaths = Object.keys(modelFiles);

    modelPaths.forEach(function (path) {
        var xml = decoder.decode(modelFiles[path]);
        var document = parser.parseFromString(xml, 'application/xml');
        if (document.getElementsByTagName('parsererror').length) {
            throw new Error('Unable to read internal 3MF file ' + path + '.');
        }
        var modelElement = document.documentElement;
        if (!modelElement || modelElement.localName.toLowerCase() !== 'model') {
            throw new Error('Internal 3MF file ' + path + ' does not contain a valid model element.');
        }

        var resources = firstChild(modelElement, 'resources');
        var objects = Object.create(null);
        childElements(resources, 'object').forEach(function (object) {
            var id = getAttribute(object, 'id');
            if (id) objects[id] = object;
        });
        modelRecords[path] = { path: path, element: modelElement, objects: objects };
    });

    var rootRecord = modelRecords[modelPaths.filter(function (path) {
        return path.toLowerCase() === '3d/3dmodel.model';
    })[0]];
    var records = Object.keys(modelRecords).map(function (path) { return modelRecords[path]; });
    var material = new THREE.MeshStandardMaterial({
        color: 0xc5cbd3,
        roughness: 0.68,
        metalness: 0.08,
        side: THREE.DoubleSide
    });
    var meshCount = 0;

    function buildObject(record, objectId, referencePath, ancestors) {
        var modelPath = resolveModelPath(record.path, referencePath);
        var targetRecord = modelRecords[modelPath];
        if (!targetRecord) {
            throw new Error('The 3MF references missing internal file ' + modelPath + '.');
        }
        var key = modelPath + '#' + objectId;
        var element = targetRecord.objects[objectId];
        if (!element) {
            throw new Error('Object ' + objectId + ' does not exist in ' + modelPath + '.');
        }
        if (ancestors.indexOf(key) !== -1) {
            throw new Error('The 3MF contains a circular reference at object ' + key + '.');
        }

        var nextAncestors = ancestors.concat(key);
        var group = new THREE.Group();
        var meshElement = firstChild(element, 'mesh');
        if (meshElement) {
            var mesh = createMesh(THREE, meshElement, material);
            if (mesh) {
                group.add(mesh);
                meshCount++;
            }
        }

        var components = firstChild(element, 'components');
        childElements(components, 'component').forEach(function (component) {
            var componentId = getAttribute(component, 'objectid');
            var componentPath = getAttribute(component, 'path');
            var child = buildObject(targetRecord, componentId, componentPath, nextAncestors);
            applyTransform(THREE, child, component);
            group.add(child);
        });
        return group;
    }

    var result = new THREE.Group();
    if (rootRecord) {
        var build = firstChild(rootRecord.element, 'build');
        childElements(build, 'item').forEach(function (item) {
            var object = buildObject(
                rootRecord,
                getAttribute(item, 'objectid'),
                getAttribute(item, 'path'),
                []
            );
            applyTransform(THREE, object, item);
            result.add(object);
        });
    }

    if (!meshCount) {
        var sourceRecords = rootRecord && Object.keys(rootRecord.objects).length ? [rootRecord] : records;
        sourceRecords.forEach(function (record) {
            Object.keys(record.objects).forEach(function (objectId) {
                var objectElement = record.objects[objectId];
                if (!firstChild(objectElement, 'mesh') && !firstChild(objectElement, 'components')) return;
                result.add(buildObject(record, objectId, '', []));
            });
        });
    }

    if (!meshCount || !result.children.length) {
        throw new Error('No valid mesh was found in the internal .model files of the 3MF.');
    }
    return result;
}
