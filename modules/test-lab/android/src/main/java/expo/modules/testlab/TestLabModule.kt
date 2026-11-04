package expo.modules.testlab

import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// goodparts-p71g: Firebase Test Lab, which runs Play's pre-launch report, sets this system
// setting to "true" on its devices. Google documents it as the way an app detects Test Lab.
private const val TEST_LAB_SETTING = "firebase.test.lab"

class TestLabModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TestLab")

    // The raw value, or null when the setting is absent or unreadable. The JS side decides what
    // counts as Test Lab, so the rule stays in one tested place.
    Function("testLabSetting") {
      readSetting()
    }
  }

  private fun readSetting(): String? {
    val resolver = appContext.reactContext?.contentResolver ?: return null
    return try {
      Settings.System.getString(resolver, TEST_LAB_SETTING)
    } catch (e: Exception) {
      null
    }
  }
}
