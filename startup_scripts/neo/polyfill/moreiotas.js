// port of MoreIotas 1.20.1 (https://github.com/FallingColors/MoreIotas) type section
// original repo under MIT license

;(() => {
    if (Platform.isLoaded('moreiotas')) return
    let { IotaJS, ActionRegistryJS } = HexJS
    let { Iota, Vec3Iota, EntityIota, ListIota, NullIota, TreeList, MishapInvalidIota, HexIotaTypes } = HexJS.APIFlat
    /** @type {typeof import('@package/net/minecraft/core/registries').$BuiltInRegistries} */
    let BuiltInRegistries = Java.loadClass('net.minecraft.core.registries.BuiltInRegistries')
    let ItemStack = Java.loadClass('net.minecraft.world.item.ItemStack')

    // helpers
    let entityTypeOf = id => BuiltInRegistries.ENTITY_TYPE.get(id)
    let itemOf = id => BuiltInRegistries.ITEM.get(id)
    let blockOf = id => BuiltInRegistries.BLOCK.get(id)
    let entityTypeId = entity => `${entity.type}`

    // item type payload helpers, ported from ItemTypeIota#toleratesOther
    /** @param {Internal.$CompoundTag} data */
    let itemPayload = data => (data.contains('item') ? data.getString('item') : null)
    /** @param {Internal.$CompoundTag} data */
    let blockPayload = data => (data.contains('block') ? data.getString('block') : null)
    let itemTypeTolerates = (a, b) => {
        let aItem = itemPayload(a)
        let aBlock = blockPayload(a)
        let bItem = itemPayload(b)
        let bBlock = blockPayload(b)
        if (aBlock && bBlock) return aBlock === bBlock
        if (aItem && bItem) return aItem === bItem
        let itemOnly = aItem || bItem
        let blockOnly = aBlock || bBlock
        let asItemId = blockOf(blockOnly).asItem().id
        if (asItemId === 'minecraft:air' && blockOnly !== 'minecraft:air') return false
        return itemOnly === asItemId
    }

    // iota types
    let EntityTypeIotaType = IotaJS.type('moreiotas:entity_type')
        .setConstTruthy(true)
        .setTolerate((self, other) => Iota.typesMatch(self, other) && other.data.getString('id') === self.data.getString('id'))
        .setDisplay(iota => {
            let type = entityTypeOf(iota.data.getString('id'))
            return type.description.copy().append(' ').append(Text.translate('moreiotas.spelldata.entity_type')).darkAqua()
        })
        .setConstColor(0xff5555ff)

    let ItemTypeIotaType = IotaJS.type('moreiotas:item_type')
        .setTruthy(iota => {
            let { data } = iota
            if (itemPayload(data)) return itemPayload(data) !== 'minecraft:air'
            return !blockOf(blockPayload(data)).defaultBlockState().isAir()
        })
        .setTolerate((self, other) => Iota.typesMatch(self, other) && itemTypeTolerates(self.data, other.data))
        .setDisplay(iota => {
            let { data } = iota
            if (itemPayload(data)) return itemOf(itemPayload(data)).getName(ItemStack.EMPTY).gold()
            return blockOf(blockPayload(data)).name.gold()
        })
        .setConstColor(0xfffeaa01)

    let IotaTypeIotaType = IotaJS.type('moreiotas:iota_type')
        .setConstTruthy(true)
        .setTolerate((self, other) => Iota.typesMatch(self, other) && other.data.getString('id') === self.data.getString('id'))
        .setDisplay(iota => Text.translate(`hexcasting.iota.${iota.data.getString('id')}`).darkPurple())
        .setConstColor(0xff553355)

    let makeEntityTypeIota = id => new IotaJS({ id }, EntityTypeIotaType)
    let makeItemTypeIota = item => new IotaJS({ item }, ItemTypeIotaType)
    let makeBlockTypeIota = block => new IotaJS({ block }, ItemTypeIotaType)
    let makeIotaTypeIota = id => new IotaJS({ id }, IotaTypeIotaType)

    let entityTypeProbe = makeEntityTypeIota('minecraft:pig')
    // accepts type iota or entity iota, ported from List<Iota>#getEntityType
    let typeIdOfArg = (args, idx, argc) => {
        let iota = args.data.get(idx)
        if (Iota.typesMatch(iota, entityTypeProbe)) return iota.data.getString('id')
        if (iota instanceof EntityIota) return entityTypeId(args.entity(idx))
        throw MishapInvalidIota.ofType(iota, argc - (idx + 1), 'type.entity')
    }

    // pattern series
    ;(() => {
        // type/to_item: "qaqqaea", EAST, ported from OperatorExtractItem
        ActionRegistryJS.of('EAST,qaqqaea', 'moreiotas:type/to_item').setOperateArgsSplit(1, (args, env) => {
            let iota = args.data.get(0)
            if (iota instanceof Vec3Iota) {
                let pos = iota.vec3
                if (!env.isVecInRange(pos)) return [new NullIota()]
                return [makeBlockTypeIota(env.world.getBlockState(BlockPos.containing(pos)).block.id)]
            }
            if (iota instanceof EntityIota) {
                let entity = args.entity(0)
                if (entity.id == 'minecraft:item' || entity.id == 'minecraft:item_frame') return [makeItemTypeIota(entity.item.id)]
            }
            throw MishapInvalidIota.of(iota, 0, 'blockitementityitemframeitem')
        })

        // type/entity: "qawde", SOUTH_WEST
        ActionRegistryJS.of('SOUTH_WEST,qawde', 'moreiotas:type/entity').setOperateArgsSplit(1, (args, env) => [
            makeEntityTypeIota(entityTypeId(args.entity(0))),
        ])

        // type/iota: "awd", SOUTH_WEST
        ActionRegistryJS.of('SOUTH_WEST,awd', 'moreiotas:type/iota').setOperateArgsSplit(1, (args, env) => [
            makeIotaTypeIota(HexIotaTypes.REGISTRY.getKey(args.data.get(0).type).toString()),
        ])

        // type/item_held: "edeedqd", SOUTH_WEST
        ActionRegistryJS.of('SOUTH_WEST,edeedqd', 'moreiotas:type/item_held').setOperate(env => {
            for (let info of env.primaryStacks) {
                let stack = info.stack()
                if (!stack.empty) return [makeItemTypeIota(stack.id)]
            }
            return [new NullIota()]
        })

        // get_entity/type: "dadqqqqqdad", NORTH_EAST
        ActionRegistryJS.of('NORTH_EAST,dadqqqqqdad', 'moreiotas:get_entity/type').setOperateArgsSplit(2, (args, env) => {
            let typeId = typeIdOfArg(args, 0, 2)
            let pos = args.vec3(1)
            env.assertVecInRange(pos)
            let aabb = AABB.ofBlock(pos)

            let found = null
            let best = Infinity
            for (let entity of env.world.getEntities(null, aabb)) {
                if (!env.isEntityInRange(entity, true) || !entity.isAlive() || entity.isSpectator()) continue
                if (entityTypeId(entity) !== typeId) continue
                let dist = entity.distanceToSqr(pos)
                if (dist < best) {
                    best = dist
                    found = entity
                }
            }
            return [found ? new EntityIota(found) : new NullIota()]
        })

        // zone_entity/type & zone_entity/not_type, ported from OpGetEntitiesByDyn
        let registerZoneEntity = (pattern, id, negate) =>
            ActionRegistryJS.of(pattern, id).setOperateArgsSplit(3, (args, env) => {
                let typeId = typeIdOfArg(args, 0, 3)
                let pos = args.vec3(1)
                let radius = args.double(2)
                if (radius < 0) throw MishapInvalidIota.of(args.data.get(2), 0, 'double.positive')
                env.assertVecInRange(pos)
                let aabb = AABB.of(
                    pos.x() - radius,
                    pos.y() - radius,
                    pos.z() - radius,
                    pos.x() + radius,
                    pos.y() + radius,
                    pos.z() + radius,
                )

                let found = []
                for (let entity of env.world.getEntities(null, aabb)) {
                    if (!env.isEntityInRange(entity, true) || !entity.isAlive() || entity.isSpectator()) continue
                    if (entity.distanceToSqr(pos) > radius * radius) continue
                    if ((entityTypeId(entity) === typeId) === negate) continue
                    found.push(entity)
                }
                found.sort((a, b) => a.distanceToSqr(pos) - b.distanceToSqr(pos))
                return [new ListIota(TreeList.from(found.map(entity => new EntityIota(entity))))]
            })

        // zone_entity/type: "waweeeeewaw", SOUTH_EAST
        registerZoneEntity('SOUTH_EAST,waweeeeewaw', 'moreiotas:zone_entity/type', false)
        // zone_entity/not_type: "wdwqqqqqwdw", NORTH_EAST
        registerZoneEntity('NORTH_EAST,wdwqqqqqwdw', 'moreiotas:zone_entity/not_type', true)
    })()

    // interop
    if (Platform.isLoaded('hexparse')) {
        let HexParseAPI = Java.loadClass('io.yukkuric.hexparse.api.HexParseAPI')
        let HexParseConfig = Java.loadClass('io.yukkuric.hexparse.config.HexParseConfig')
        let PluginIotaFactory = Java.loadClass('io.yukkuric.hexparse.parsers.PluginIotaFactory')
        let MetaHolder = Java.loadClass('io.yukkuric.hexparse.parsers.meta.MetaHolder')
        let CompoundTag = Java.loadClass('net.minecraft.nbt.CompoundTag')

        let TYPE_ENTITY = 'moreiotas:entity_type'
        let TYPE_ITEM = 'moreiotas:item_type'
        let TYPE_IOTA = 'moreiotas:iota_type'

        let withNs = (id, ns) => (id.indexOf(':') < 0 ? `${ns}:${id}` : id)
        let omitNs = (id, ns) => (id.startsWith(`${ns}:`) ? id.substring(ns.length + 1) : id)
        // payload stored under "data" by IotaJS codec, unlike the mod's own "value"
        let typedNbt = (type, data) => PluginIotaFactory.makeType(type, data, 'data')
        let getTypeParseCost = () => HexParseConfig.parserBaseCost()

        // type/entity_xxx
        HexParseAPI.AddForthParser(
            {
                match: node => node.startsWith('type/entity_'),
                parse: node => {
                    let data = new CompoundTag()
                    data.putString('id', withNs(node.substring('type/entity_'.length), 'minecraft'))
                    return typedNbt(TYPE_ENTITY, data)
                },
                ignored: () => false,
                getCost: getTypeParseCost,
            },
            'moreiotas:type/entity',
        )

        // type/item_xxx & type/block_xxx
        let addItemForthParser = (prefix, key) =>
            HexParseAPI.AddForthParser(
                {
                    match: node => node.startsWith(prefix),
                    parse: node => {
                        let data = new CompoundTag()
                        data.putString(key, withNs(node.substring(prefix.length), 'minecraft'))
                        return typedNbt(TYPE_ITEM, data)
                    },
                    ignored: () => false,
                    getCost: getTypeParseCost,
                },
                `moreiotas:type/${key}`,
            )
        addItemForthParser('type/item_', 'item')
        addItemForthParser('type/block_', 'block')

        // type_xxx / type/iota_xxx
        HexParseAPI.AddForthParser(
            {
                match: node => node.startsWith('type_') || node.startsWith('type/iota_'),
                parse: node => {
                    let data = new CompoundTag()
                    data.putString('id', withNs(node.substring(node.indexOf('_') + 1), 'hexcasting'))
                    return typedNbt(TYPE_IOTA, data)
                },
                ignored: () => false,
                getCost: getTypeParseCost,
            },
            'moreiotas:type/iota',
        )

        // iota -> text
        let addBackParser = (type, toText) => {
            let parser = {
                match: node => node.getString('type') === type,
                parse: node => toText(node.getCompound('data')),
                receiveConfigNum: num => {},
            }
            parser.parseAndCollect = node => {
                let res = parser.parse(node)
                if (MetaHolder.enabled(MetaHolder.ADDONS)) MetaHolder.addNamespace('moreiotas')
                return res
            }
            HexParseAPI.AddBackParser(parser, type)
        }
        addBackParser(TYPE_ENTITY, data => `type/entity_${omitNs(data.getString('id'), 'minecraft')}`)
        addBackParser(TYPE_ITEM, data => {
            let key = data.contains('item') ? 'item' : 'block'
            return `type/${key}_${omitNs(data.getString(key), 'minecraft')}`
        })
        addBackParser(TYPE_IOTA, data => `type_${omitNs(data.getString('id'), 'hexcasting')}`)
    }
})()

