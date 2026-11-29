// port of Hexal 1.20.1 (https://github.com/FallingColors/Hexal) gate section
// original repo under MIT license

;(() => {
    if (Platform.isLoaded('hexal')) return
    let { IotaJS, ActionRegistryJS } = HexJS
    let {
        Iota,
        Vec3Iota,
        BooleanIota,
        EntityIota,
        NullIota,
        MishapInvalidIota,
        MishapNotEnoughArgs,
        MishapImmuneEntity,
        MishapBadLocation,
        MishapOthersName,
        MishapEntityNotFound,
        MediaConstants,
        HexEvalSounds,
        OperatorSideEffect,
    } = HexJS.APIFlat
    /** @type {typeof import('@package/net/minecraft/core/registries').$BuiltInRegistries} */
    let BuiltInRegistries = Java.loadClass('net.minecraft.core.registries.BuiltInRegistries')
    let CompoundTag = Java.loadClass('net.minecraft.nbt.CompoundTag')
    let Vec3 = Java.loadClass('net.minecraft.world.phys.Vec3')
    let HexTagsEntities = Java.loadClass('at.petrak.hexcasting.api.mod.HexTags$Entities')

    // config
    let STORAGE_KEY = 'yc:gate_storage'
    let GATE_TYPE = 'hexal:gate'
    let CANNOT_TELEPORT = HexTagsEntities.CANNOT_TELEPORT
    let STICKY_TELEPORTERS = HexTagsEntities.STICKY_TELEPORTERS
    // default costs in dust, ported from HexalConfig
    let MAKE_GATE_COST = Math.floor(MediaConstants.DUST_UNIT * 320.0)
    let MARK_GATE_COST = Math.floor(MediaConstants.DUST_UNIT * 0.05)
    let CLOSE_GATE_COST = Math.floor(MediaConstants.DUST_UNIT * 2.5)
    let CLOSE_GATE_DISTANCE_COST_FACTOR = Math.floor(MediaConstants.DUST_UNIT * 0.1)
    let MAX_GATE_OFFSET = 32.0

    // helpers
    /**
     * fetch gate storage from env
     * @param {Internal.$CastingEnvironment} env
     * @returns {Internal.$CompoundTag}
     */
    let getGateStorage = env => {
        let root = env.world.persistentData
        if (!root[STORAGE_KEY]) root[STORAGE_KEY] = {}
        return root[STORAGE_KEY]
    }
    /**
     * reads marked entity uuid strings of given gate index
     * @param {Internal.$CompoundTag} storage
     * @returns {string[]}
     */
    let markedUuids = (storage, index) => {
        let raw = storage.getString(`hexal:marked/${index}`)
        return raw ? raw.split(',') : []
    }
    /**
     * writes marked entity uuid strings of given gate index
     * @param {Internal.$CompoundTag} storage
     */
    let setMarkedUuids = (storage, index, uuids) => storage.putString(`hexal:marked/${index}`, uuids.join(','))
    /**
     * checks whether given iota is a gate iota
     */
    let isGateIota = iota => Iota.typesMatch(iota, gateProbe)
    /**
     * reads gate iota from given arg
     * @returns {Internal.$Iota}
     */
    let gateOf = (iota, argc, idx) => {
        if (isGateIota(iota)) return iota
        throw MishapInvalidIota.ofType(iota, argc - (idx + 1), 'gate')
    }
    let gateIndex = iota => iota.data.getInt('index')
    let isDriftingGate = iota => iota.data.getByte('target_type') === 0
    /**
     * resolves gate destination, null when drifting or entity anchor is missing
     * @returns {Internal.$Vec3}
     */
    let gateTargetPos = (gate, level) => {
        let data = gate.data
        let type = data.getByte('target_type')
        if (type === 0) return null
        let offset = new Vec3(data.getDouble('target_x'), data.getDouble('target_y'), data.getDouble('target_z'))
        if (type === 1) return offset
        let anchor = level.getEntity(data.getString('target_uuid'))
        return anchor ? anchor.position().add(offset) : null
    }
    /**
     * collects marked entities of given gate index
     * @returns {Internal.$Entity[]}
     */
    let markedOf = (env, index) => {
        let level = env.world
        let out = []
        for (let id of markedUuids(getGateStorage(env), index)) {
            let entity = level.getEntity(id)
            if (entity) out.push(entity)
        }
        return out
    }
    let markEntity = (env, index, entity) => {
        let storage = getGateStorage(env)
        let uuids = markedUuids(storage, index)
        if (uuids.indexOf(entity.stringUuid) < 0) uuids.push(entity.stringUuid)
        setMarkedUuids(storage, index, uuids)
    }
    let unmarkEntity = (env, index, entity) => {
        let storage = getGateStorage(env)
        let uuids = markedUuids(storage, index)
        let at = uuids.indexOf(entity.stringUuid)
        if (at >= 0) uuids.splice(at, 1)
        setMarkedUuids(storage, index, uuids)
    }
    let clearMarked = (env, index) => setMarkedUuids(getGateStorage(env), index, [])
    /**
     * checks whether entity type is in given tag
     * @param {Internal.$Entity} entity
     */
    let inEntityTag = (entity, tag) => BuiltInRegistries.ENTITY_TYPE.get(entity.type).is(tag)
    /**
     * reads vec3 from given arg
     * @returns {Internal.$Vec3}
     */
    let vec3Of = (iota, argc, idx) => {
        if (iota instanceof Vec3Iota) return iota.vec3
        throw MishapInvalidIota.ofType(iota, argc - (idx + 1), 'vector')
    }

    // teleport, ported from OpCloseGate
    let teleportRespectSticky = (teleportee, teleporteeIds, delta) => {
        recursiveDismount(teleportee, teleporteeIds)
        if (!aboveStackRoot(teleportee, teleporteeIds)) {
            let target = teleportee.position().add(delta)
            teleportee.stopRiding()
            teleportee.teleportTo(target.x(), target.y(), target.z())
        }
    }
    let recursiveDismount = (base, teleporteeIds) => {
        let sticky = inEntityTag(base, STICKY_TELEPORTERS)
        for (let passenger of base.passengers) {
            if (inEntityTag(passenger, CANNOT_TELEPORT) || (!sticky && !teleporteeIds.has(passenger.stringUuid))) {
                passenger.stopRiding()
            } else {
                recursiveDismount(passenger, teleporteeIds)
            }
        }
    }
    let aboveStackRoot = (toCheck, teleporteeIds) => {
        let vehicle = toCheck.getVehicle()
        if (!vehicle) return false
        let lowerVehicle = vehicle.getVehicle()
        let vehicleGated = teleporteeIds.has(vehicle.stringUuid)
        if (!lowerVehicle) return vehicleGated
        return vehicleGated || (teleporteeIds.has(lowerVehicle.stringUuid) && inEntityTag(lowerVehicle, STICKY_TELEPORTERS))
    }
    /**
     * builds a spell effect, prechecking media before execution
     * @param {Internal.$CastingEnvironment} env
     */
    let spellOf = (action, env, cast) => {
        action.preCheckMedia(env)
        return [OperatorSideEffect.AttemptSpell({ cast }, true, true), HexEvalSounds.SPELL.get()]
    }

    // iotajs eq
    let GateIotaType = IotaJS.type(GATE_TYPE)
        .setConstTruthy(true)
        .setTolerate((self, other) => Iota.typesMatch(self, other) && other.data.getInt('index') === self.data.getInt('index'))
        .setDisplay(iota => {
            let { data } = iota
            let ret = Text.translate('hexal.spelldata.gate', data.getInt('index'))
            if (data.getByte('target_type') === 0) return ret.lightPurple()
            let offset = `${data.getDouble('target_x').toFixed(2)}, ${data.getDouble('target_y').toFixed(2)}, ${data.getDouble('target_z').toFixed(2)}`
            if (data.getByte('target_type') === 1) return ret.append(` (${offset})`).lightPurple()
            return ret.append(` (${data.getString('target_name')}, ${offset})`).lightPurple()
        })
        .setConstColor(0xffff55ff)

    let gateProbe = new IotaJS(new CompoundTag(), GateIotaType)
    /**
     * builds gate payload nbt, ported from GateIota#serialize
     * @returns {Internal.$CompoundTag}
     */
    let gatePayload = (index, pos, target) => {
        let payload = new CompoundTag()
        payload.putInt('index', index)
        let type = 0
        if (target) {
            type = 2
            if (!pos) pos = Vec3.ZERO
        } else if (pos) {
            type = 1
        }
        payload.putByte('target_type', type)
        if (pos) {
            payload.putDouble('target_x', pos.x())
            payload.putDouble('target_y', pos.y())
            payload.putDouble('target_z', pos.z())
        }
        if (target) {
            payload.putString('target_uuid', target.stringUuid)
            payload.putString('target_name', target.getName().getString())
        }
        return payload
    }
    /**
     * allocates a fresh gate index
     * @param {Internal.$CastingEnvironment} env
     */
    let nextGateIndex = env => {
        let storage = getGateStorage(env)
        let index = storage.getInt('hexal:current_gate_num')
        storage.putInt('hexal:current_gate_num', index + 1)
        return index
    }
    /**
     * creates a gate iota
     * @returns {Internal.$Iota}
     */
    let makeGateIota = (index, pos, target) => new IotaJS(gatePayload(index, pos, target), GateIotaType)

    // pattern series
    ;(() => {
        // gate/make: "qwqwqwqwqwqqeaeaeaeaeae", WEST, makeGateCost
        let gate_make = ActionRegistryJS.of('WEST,qwqwqwqwqwqqeaeaeaeaeae', 'hexal:gate/make').setOperateMutableStack((stack, env) => {
            let top = stack.size() > 0 ? stack.get(stack.size() - 1) : null
            let argc = top instanceof EntityIota ? 2 : 1
            if (stack.size() < argc) throw new MishapNotEnoughArgs(argc, stack.size())
            gate_make.preCheckMedia(env)

            let args = []
            for (let i = 0; i < argc; i++) args.unshift(stack.removeLast())

            if (args[0] instanceof NullIota) {
                stack.add(makeGateIota(nextGateIndex(env), null, null))
                return []
            }

            let vec = vec3Of(args[0], argc, 0)
            let target = null
            if (argc === 2) {
                let entityIota = args[1]
                if (!(entityIota instanceof EntityIota)) throw MishapInvalidIota.ofType(entityIota, argc - 2, 'entity')
                target = entityIota.getEntity(env.world)
                if (!target) throw MishapEntityNotFound.of(entityIota)
                if (target.isPlayer() && target.stringUuid !== env.castingEntity.stringUuid) throw new MishapOthersName(target)
                env.assertVecInRange(target.position())
                if (vec.length() > MAX_GATE_OFFSET) throw MishapInvalidIota.of(args[0], 1, 'gate.offset', MAX_GATE_OFFSET)
            } else {
                env.assertVecInRange(vec)
            }

            stack.add(makeGateIota(nextGateIndex(env), vec, target))
            return []
        })
        gate_make.mediaCost = MAKE_GATE_COST

        // gate/mark: "qaqeede", WEST, markGateCost
        let gate_mark = ActionRegistryJS.of('WEST,qaqeede', 'hexal:gate/mark').setOperateArgsSplit(2, (args, env) => {
            let gate = gateOf(args.data.get(0), 2, 0)
            let entity = args.entity(1)
            env.assertEntityInRange(entity)
            if (inEntityTag(entity, CANNOT_TELEPORT)) throw new MishapImmuneEntity(entity)
            let index = gateIndex(gate)
            return spellOf(gate_mark, env, () => markEntity(env, index, entity))
        })
        gate_mark.mediaCost = MARK_GATE_COST

        // gate/unmark: "edeqqaq", EAST
        let gate_unmark = ActionRegistryJS.of('EAST,edeqqaq', 'hexal:gate/unmark').setOperateArgsSplit(2, (args, env) => {
            let gate = gateOf(args.data.get(0), 2, 0)
            let entity = args.entity(1)
            env.assertEntityInRange(entity)
            let index = gateIndex(gate)
            return spellOf(gate_unmark, env, () => unmarkEntity(env, index, entity))
        })

        // gate/mark/get: "edwwdeeede", EAST
        ActionRegistryJS.of('EAST,edwwdeeede', 'hexal:gate/mark/get').setOperateArgsSplit(2, (args, env) => {
            let gate = gateOf(args.data.get(0), 2, 0)
            let entity = args.entity(1)
            return [new BooleanIota(markedUuids(getGateStorage(env), gateIndex(gate)).indexOf(entity.stringUuid) >= 0)]
        })

        // gate/closeable: "qqqwwqqqwqaqdde", WEST
        ActionRegistryJS.of('WEST,qqqwwqqqwqaqdde', 'hexal:gate/closeable').setOperateArgsSplit(1, (args, env) => {
            let gate = gateOf(args.data.get(0), 1, 0)
            if (isDriftingGate(gate)) return [new BooleanIota(true)]
            let targetPos = gateTargetPos(gate, env.world)
            if (!targetPos) return [new BooleanIota(false)]
            return [new BooleanIota(env.isVecInWorld(targetPos.subtract(0, 1, 0)))]
        })

        // gate/close: "qqqwwqqqwqqawdedw", WEST, closeGateCost + distance cost
        let gate_close = ActionRegistryJS.of('WEST,qqqwwqqqwqqawdedw', 'hexal:gate/close').setOperateMutableStack((stack, env) => {
            let top = stack.size() > 0 ? stack.get(stack.size() - 1) : null
            let argc = top && isGateIota(top) && !isDriftingGate(top) ? 1 : 2
            if (stack.size() < argc) throw new MishapNotEnoughArgs(argc, stack.size())

            let args = []
            for (let i = 0; i < argc; i++) args.unshift(stack.removeLast())

            let gate = gateOf(args[0], argc, 0)
            let drifting = isDriftingGate(gate)
            let targetPos = drifting ? vec3Of(args[1], argc, 1) : gateTargetPos(gate, env.world)
            if (!targetPos) throw new IllegalStateException('Gate target is missing')

            // only check if in ambit when the gate is drifting
            if (drifting) env.assertVecInRange(targetPos)
            // subtract 0,1,0 when checking out-of-world to prevent teleporting into bedrock floor and falling through
            if (!env.isVecInWorld(targetPos.subtract(0, 1, 0))) throw new MishapBadLocation(targetPos, 'too_close_to_out')

            let index = gateIndex(gate)
            let gatees = markedOf(env, index)
            clearMarked(env, index)

            let cost = CLOSE_GATE_COST
            if (drifting) {
                for (let gatee of gatees) cost += Math.floor(CLOSE_GATE_DISTANCE_COST_FACTOR * gatee.position().distanceTo(targetPos))
            }

            gate_close.mediaCost = cost
            return spellOf(gate_close, env, () => {
                let gateeIds = new Set(gatees.map(gatee => gatee.stringUuid))
                for (let gatee of gatees) teleportRespectSticky(gatee, gateeIds, targetPos.subtract(gatee.position()))
            })
        })
    })()

    // interop
    if (Platform.isLoaded('hexparse')) {
        let HexParseAPI = Java.loadClass('io.yukkuric.hexparse.api.HexParseAPI')
        let HexParseConfig = Java.loadClass('io.yukkuric.hexparse.config.HexParseConfig')
        let PluginIotaFactory = Java.loadClass('io.yukkuric.hexparse.parsers.PluginIotaFactory')
        let CostTracker = Java.loadClass('io.yukkuric.hexparse.parsers.CostTracker')
        let MetaHolder = Java.loadClass('io.yukkuric.hexparse.parsers.meta.MetaHolder')

        // defaults in dust, ported from HexalConfig
        let getGateParseCost = () => HexParseConfig.parserBaseCost() + (pardoned ? 0 : MAKE_GATE_COST)
        let displayMinimal = raw => {
            let mid = raw.toFixed(4)
            let ptr = mid.length
            while (ptr > 0) {
                let c = mid.charAt(ptr - 1)
                if (c === '0') ptr--
                else {
                    if (c === '.') ptr--
                    break
                }
            }
            return mid.substring(0, ptr)
        }
        // ported from PluginIotaFactory#makeGate, "data" key because of the IotaJS codec
        /** @returns {Internal.$CompoundTag} */
        let makeGateNbt = (index, pos, target) => PluginIotaFactory.makeType(GATE_TYPE, gatePayload(index, pos, target), 'data')

        // gate / gate_x_y_z / gate_x_y_z_self|myself|uuid
        let usedGates = new Map()
        let gateOrderId = -1
        let lastPlayer = null
        let pardoned = false
        let getGateOrder = (target, pos) => {
            let player = CostTracker.INSTANCE.player
            let ownerKey = player ? player.stringUuid : '@none'
            if (ownerKey !== lastPlayer) {
                usedGates.clear()
                gateOrderId = -1
                lastPlayer = ownerKey
            }
            let targetKey = target ? target.stringUuid : '@none'
            let posKey = pos ? `${pos.x()},${pos.y()},${pos.z()}` : '@none'
            if (!usedGates.has(targetKey)) usedGates.set(targetKey, new Map())
            let inner = usedGates.get(targetKey)
            pardoned = inner.has(posKey)
            if (!pardoned) inner.set(posKey, gateOrderId--)
            return inner.get(posKey)
        }

        HexParseAPI.AddForthParser(
            {
                match: node => /^gate(_?)/.test(node),
                parse: node => {
                    /** @type {Internal.$ServerPlayer} */
                    let self = CostTracker.INSTANCE.player
                    if (node.length <= 5) return makeGateNbt(getGateOrder(null, null), null, null)

                    let vec = [0, 0, 0]
                    let ptr = 0
                    let target = null
                    for (let frag of node.substring(5).split('_')) {
                        let raw = Number(frag)
                        if (frag !== '' && !isNaN(raw)) {
                            if (ptr < 3) vec[ptr++] = raw
                            continue
                        }
                        let lowered = frag.toLowerCase()
                        if (lowered === 'self' || lowered === 'myself') {
                            target = self
                            continue
                        }
                        let anchor = self.level.getEntity(frag)
                        if (anchor && anchor.player && anchor.stringUuid !== self.stringUuid) {
                            throw new RuntimeException(Text.translate('hexcasting.mishap.others_name', anchor.getName()).string)
                        }
                        target = anchor
                    }

                    let pos = ptr > 0 ? new Vec3(vec[0], vec[1], vec[2]) : null
                    if (target && pos && pos.length() > MAX_GATE_OFFSET) {
                        throw new RuntimeException(Text.translate('hexcasting.mishap.invalid_value.gate.offset', MAX_GATE_OFFSET).string)
                    }
                    return makeGateNbt(getGateOrder(target, pos), pos, target)
                },
                ignored: () => false,
                getCost: getGateParseCost,
            },
            'hexal:gate',
        )

        // gate iota -> gate_x_y_z_<uuid>
        let gateBack = {
            match: node => node.getString('type') === GATE_TYPE,
            parse: node => {
                let data = node.getCompound('data')
                let type = data.getByte('target_type')
                if (type <= 0 || type > 2) return 'gate'
                let res = `gate_${displayMinimal(data.getDouble('target_x'))}_${displayMinimal(data.getDouble('target_y'))}_${displayMinimal(data.getDouble('target_z'))}`
                if (type === 2) res += `_${data.getString('target_uuid')}`
                return res
            },
            receiveConfigNum: num => {},
        }
        gateBack.parseAndCollect = node => {
            let res = gateBack.parse(node)
            if (MetaHolder.enabled(MetaHolder.ADDONS)) MetaHolder.addNamespace('hexal')
            return res
        }
        HexParseAPI.AddBackParser(gateBack, GATE_TYPE)
    }
})()

