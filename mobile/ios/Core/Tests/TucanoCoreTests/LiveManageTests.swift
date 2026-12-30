import Foundation
import Testing
@testable import TucanoCore

/// The management calls the app makes, against a real server, with the same shapes the screens send.
/// Only with TUCANO_TEST_MANAGE: it creates a channel, a routine and a skill, and removes them.
@Suite("Managing a real server", .enabled(if: ProcessInfo.processInfo.environment["TUCANO_TEST_MANAGE"] != nil))
struct LiveManageTests {
    @Test("wiki changes, channel, routine, skill, agent, settings")
    func manage() async throws {
        let pairing = try #require(Pairing.parse(ProcessInfo.processInfo.environment["TUCANO_TEST_LINK"] ?? ""))
        let link = Link(origin: pairing.origin, token: try #require(pairing.token, "TUCANO_TEST_LINK: a link with a token or a device key, not a one-time code"), pin: pairing.pin)
        var events = await link.incoming().makeAsyncIterator()
        guard case .hello = await events.next() else { Issue.record("no hello"); return }
        let snap = try await link.call("snapshot", as: Snapshot.self)
        print("skills: \(snap.skills.count), isolated computers: \(snap.isolatedComputers), settings fields: \(snap.settings.raw.count)")
        #expect(!snap.agents.first!.raw.isEmpty)

        // the wiki's pending changes, read only
        let changes = try await link.call("wikiChanges", ["state": .string("pending")], as: [WikiChange].self)
        print("pending wiki changes: \(changes.count), first ops: \(changes.first?.ops.map(\.op) ?? [])")
        if let c = changes.first {
            let one = try await link.call("wikiChange", ["id": .string(c.id)], as: WikiChange.self)
            #expect(one.id == c.id && !one.ops.isEmpty)
        }

        // a channel: create, members, topic, rename, delete
        let agent = try #require(snap.agents.first { $0.isTeam })
        let channel = try #require(try await link.call("createChannel", ["name": .string("teste-ios-app")])?.plain)
        try await link.call("setChannelMembers", ["id": .string(channel), "agentIds": .array([.string(agent.id)])])
        try await link.call("setTopic", ["id": .string(channel), "topic": .string("teste")])
        try await link.call("renameChannel", ["id": .string(channel), "name": .string("teste-ios-app-2")])

        // a routine there, off, by poll-less schedule; then removed
        let routine: [String: JSON] = [
            "name": .string("Teste do app iOS"), "agentId": .string(agent.id), "conversationId": .string(channel),
            "prompt": .string("teste"), "enabled": .bool(false), "schedule": .object(["days": .array([.number(1)]), "time": .string("09:00")]),
        ]
        let saved = try await link.call("saveRoutine", ["routine": .object(routine)], as: Routine.self)
        #expect(saved.name == "Teste do app iOS" && !saved.enabled)
        try await link.call("removeRoutine", ["id": .string(saved.id)])
        try await link.call("deleteConversation", ["id": .string(channel)])

        // a skill: save, versions, remove
        let skill = try await link.call("saveSkill", ["skill": .object(["name": .string("teste-ios-app"), "description": .string("teste"), "body": .string("# teste"), "agents": .array([])])], as: Skill.self)
        let versions = try await link.call("skillVersions", ["skillId": .string(skill.id)], as: [SkillVersion].self)
        print("skill versions: \(versions.count)")
        try await link.call("removeSkill", ["id": .string(skill.id)])

        // an agent saved as it is: the whole record goes back
        try await link.call("saveAgent", ["agent": .object(agent.raw), "channelIds": .array(snap.conversations.filter { $0.isChannel && $0.members.contains(agent.id) }.map { .string($0.id) })])

        // a setting set to what it already is
        if let ttl = snap.settings.raw["approvalTtlHours"] { try await link.call("updateSettings", ["patch": .object(["approvalTtlHours": ttl])]) }

        // a connector's tool list decodes
        print("connectors: " + snap.connectors.map { "\($0.name)(\($0.auth), \($0.tools.count))" }.joined(separator: ", "))
        await link.stop()
    }
}
