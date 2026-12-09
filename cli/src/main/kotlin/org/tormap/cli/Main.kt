package org.tormap.cli

import com.github.ajalt.clikt.completion.CompletionCommand
import com.github.ajalt.clikt.core.CliktError
import com.github.ajalt.clikt.core.ProgramResult
import com.github.ajalt.clikt.core.UsageError
import com.github.ajalt.clikt.core.context
import com.github.ajalt.clikt.core.parse
import com.github.ajalt.clikt.core.subcommands
import java.io.IOException
import java.io.PrintStream
import kotlin.system.exitProcess

fun main(args: Array<String>) {
    // Also System.out and System.err, so that not even the stack trace of an uncaught exception, whose message may
    // quote the server, can write control characters to the terminal
    val stdout = TerminalSafePrintStream.wrap(System.out)
    val stderr = TerminalSafePrintStream.wrap(System.err)
    System.setOut(stdout)
    System.setErr(stderr)
    exitProcess(runCli(args, stdout, stderr, System::getenv))
}

/**
 * Runs the CLI and returns the exit code (see [ExitCode]); stdout and stderr are parameters for tests. Both are wrapped
 * in a [TerminalSafePrintStream], so nothing the CLI prints can contain control characters, whatever the code path.
 */
fun runCli(args: Array<String>, rawStdout: PrintStream, rawStderr: PrintStream, env: (String) -> String?): Int {
    val stdout = TerminalSafePrintStream.wrap(rawStdout)
    val stderr = TerminalSafePrintStream.wrap(rawStderr)
    val command = Tormap(stdout, stderr, env).subcommands(
        Days(),
        Relays(),
        Relay(),
        Search(),
        Family(),
        AutonomousSystems(),
        Stats(),
        Usage(),
        Events(),
        CompletionCommand(name = "completion", help = "Print a shell completion script for bash, zsh or fish."),
    )
    command.context {
        echoMessage = { _, message, trailingNewline, err ->
            val stream = if (err) stderr else stdout
            if (trailingNewline) stream.println(message) else stream.print(message)
        }
    }
    return try {
        command.parse(hoistGlobalOptions(args))
        ExitCode.OK
    } catch (result: ProgramResult) {
        result.statusCode
    } catch (error: CliktError) {
        // Help and --version are CliktErrors too, printed to stdout with status 0
        command.echoFormattedHelp(error)
        if (error is UsageError) ExitCode.USAGE else error.statusCode
    } catch (error: NotFound) {
        stderr.println("tormap: ${sanitize(error.message.orEmpty())}")
        ExitCode.NOT_FOUND
    } catch (error: Ambiguous) {
        stderr.println(
            sanitize(
                "tormap: ${error.matches.size} relays are named '${error.query}' on ${error.day}. Use one of these fingerprints:",
            ),
        )
        error.matches.forEach { stderr.println(sanitize("  ${it.text("fingerprint")}  ${it.text("country")}")) }
        ExitCode.AMBIGUOUS
    } catch (error: CheckFailed) {
        // The message quotes the relay's nickname and flags from the API
        stderr.println("tormap: ${sanitize(error.message.orEmpty())}")
        ExitCode.CHECK_FAILED
    } catch (error: ApiException) {
        // Error messages can quote the server, e.g. the message of a 400 response
        stderr.println("tormap: ${sanitize(error.message.orEmpty())}")
        ExitCode.ERROR
    } catch (error: IOException) {
        // E.g. --output names a missing directory or a file that can not be written
        stderr.println("tormap: ${sanitize(error.message ?: error.javaClass.simpleName)}")
        ExitCode.ERROR
    }
}

private val GLOBAL_OPTIONS_WITH_VALUE =
    setOf("--api-url", "--proxy", "--format", "-f", "--output", "-o", "--cache-dir", "--timeout")
private val GLOBAL_FLAGS = setOf("--no-cache", "--quiet", "-q")

/**
 * Moves the options of the root command in front of the subcommand, so `tormap relays --format csv` works like
 * `tormap --format csv relays`. Arguments after `--` stay where they are.
 */
internal fun hoistGlobalOptions(args: Array<String>): Array<String> {
    val global = mutableListOf<String>()
    val rest = mutableListOf<String>()
    var index = 0
    while (index < args.size) {
        val arg = args[index]
        val name = arg.substringBefore("=")
        when {
            arg == "--" -> {
                rest += args.drop(index)
                break
            }

            arg in GLOBAL_FLAGS -> global += arg

            name in GLOBAL_OPTIONS_WITH_VALUE && arg.contains("=") -> global += arg

            arg in GLOBAL_OPTIONS_WITH_VALUE && index + 1 < args.size -> {
                global += arg
                global += args[++index]
            }

            else -> rest += arg
        }
        index++
    }
    return (global + rest).toTypedArray()
}
