package com.foroscreation.ai.ui.navigation

import android.app.Application
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddComment
import androidx.compose.material.icons.outlined.AutoFixHigh
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Hub
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Terminal
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.foroscreation.ai.ForosApp
import com.foroscreation.ai.data.db.ConversationEntity
import com.foroscreation.ai.ui.components.ForosBrandMark
import com.foroscreation.ai.ui.screens.AboutScreen
import com.foroscreation.ai.ui.screens.ChatScreen
import com.foroscreation.ai.ui.screens.ChatViewModel
import com.foroscreation.ai.ui.screens.DownloadsScreen
import com.foroscreation.ai.ui.screens.ImageEditorScreen
import com.foroscreation.ai.ui.screens.ImageEditorViewModel
import com.foroscreation.ai.ui.screens.IntegrationsScreen
import com.foroscreation.ai.ui.screens.IntegrationsViewModel
import com.foroscreation.ai.ui.screens.ModelsScreen
import com.foroscreation.ai.ui.screens.ModelsViewModel
import com.foroscreation.ai.ui.screens.SettingsScreen
import com.foroscreation.ai.ui.screens.TerminalScreen
import com.foroscreation.ai.ui.screens.TerminalViewModel
import kotlinx.coroutines.launch

object ForosRoute {
    const val CHAT = "chat"
    const val TERMINAL = "terminal"
    const val IMAGE_EDIT = "image_edit"
    const val MODELS = "models"
    const val INTEGRATIONS = "integrations"
    const val DOWNLOADS = "downloads"
    const val SETTINGS = "settings"
    const val ABOUT = "about"
}

@Composable
fun ForosNavGraph() {
    val context = LocalContext.current
    val application = context.applicationContext as Application
    val app = context.applicationContext as ForosApp

    val navController = rememberNavController()
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()

    val chatViewModel: ChatViewModel = viewModel(
        factory = ChatViewModel.Factory(application, app.container),
    )
    val modelsViewModel: ModelsViewModel = viewModel(
        factory = ModelsViewModel.Factory(application, app.container),
    )
    val integrationsViewModel: IntegrationsViewModel = viewModel(
        factory = IntegrationsViewModel.Factory(application, app.container),
    )
    val imageEditorViewModel: ImageEditorViewModel = viewModel(
        factory = ImageEditorViewModel.Factory(application, app.container),
    )
    val terminalViewModel: TerminalViewModel = viewModel(
        factory = TerminalViewModel.Factory(application, app.container),
    )

    var pendingEditorImageUri by remember { mutableStateOf<Uri?>(null) }
    var renameTarget by remember { mutableStateOf<ConversationEntity?>(null) }

    val conversations by chatViewModel.conversations.collectAsStateWithLifecycle()
    val activeConvId by chatViewModel.activeConversationId.collectAsStateWithLifecycle()
    val searchQuery by chatViewModel.searchQueryFlow.collectAsStateWithLifecycle()

    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route ?: ForosRoute.CHAT

    fun navigateTo(route: String) {
        scope.launch { drawerState.close() }
        if (currentRoute != route) {
            navController.navigate(route) {
                popUpTo(ForosRoute.CHAT) { saveState = true }
                launchSingleTop = true
                restoreState = true
            }
        }
    }

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet(modifier = Modifier.width(308.dp)) {
                Column(
                    modifier = Modifier
                        .fillMaxHeight()
                        .padding(14.dp),
                ) {
                    ForosBrandMark(modifier = Modifier.padding(vertical = 6.dp))
                    Spacer(modifier = Modifier.height(10.dp))

                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.AddComment, contentDescription = null) },
                        label = { Text("New Chat") },
                        selected = currentRoute == ForosRoute.CHAT && activeConvId == null,
                        onClick = {
                            chatViewModel.startNewChat()
                            navigateTo(ForosRoute.CHAT)
                        },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.Terminal, contentDescription = null) },
                        label = { Text("Local Terminal") },
                        selected = currentRoute == ForosRoute.TERMINAL,
                        onClick = { navigateTo(ForosRoute.TERMINAL) },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.AutoFixHigh, contentDescription = null) },
                        label = { Text("Image Editing") },
                        selected = currentRoute == ForosRoute.IMAGE_EDIT,
                        onClick = { navigateTo(ForosRoute.IMAGE_EDIT) },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.Memory, contentDescription = null) },
                        label = { Text("AI Models") },
                        selected = currentRoute == ForosRoute.MODELS,
                        onClick = { navigateTo(ForosRoute.MODELS) },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.Hub, contentDescription = null) },
                        label = { Text("Integrations & APIs") },
                        selected = currentRoute == ForosRoute.INTEGRATIONS,
                        onClick = { navigateTo(ForosRoute.INTEGRATIONS) },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.Download, contentDescription = null) },
                        label = { Text("Downloads") },
                        selected = currentRoute == ForosRoute.DOWNLOADS,
                        onClick = { navigateTo(ForosRoute.DOWNLOADS) },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.Settings, contentDescription = null) },
                        label = { Text("Settings") },
                        selected = currentRoute == ForosRoute.SETTINGS,
                        onClick = { navigateTo(ForosRoute.SETTINGS) },
                    )
                    NavigationDrawerItem(
                        icon = { Icon(Icons.Outlined.Info, contentDescription = null) },
                        label = { Text("About") },
                        selected = currentRoute == ForosRoute.ABOUT,
                        onClick = { navigateTo(ForosRoute.ABOUT) },
                    )

                    HorizontalDivider(modifier = Modifier.padding(vertical = 10.dp))

                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { chatViewModel.updateSearchQuery(it) },
                        placeholder = { Text("Search history…") },
                        leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )

                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "Recent Conversations",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(modifier = Modifier.height(4.dp))

                    LazyColumn(
                        modifier = Modifier.weight(1f),
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                    ) {
                        items(conversations, key = { it.id }) { conv ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                NavigationDrawerItem(
                                    icon = { Icon(Icons.Outlined.ChatBubbleOutline, contentDescription = null, modifier = Modifier.size(18.dp)) },
                                    label = {
                                        Text(
                                            text = conv.title,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    },
                                    selected = currentRoute == ForosRoute.CHAT && activeConvId == conv.id,
                                    onClick = {
                                        chatViewModel.selectConversation(conv.id)
                                        navigateTo(ForosRoute.CHAT)
                                    },
                                    modifier = Modifier.weight(1f),
                                )
                                IconButton(
                                    onClick = { renameTarget = conv },
                                    modifier = Modifier.size(32.dp),
                                ) {
                                    Icon(Icons.Outlined.Edit, contentDescription = "Rename conversation", modifier = Modifier.size(16.dp))
                                }
                                IconButton(
                                    onClick = { chatViewModel.deleteConversation(conv.id) },
                                    modifier = Modifier.size(32.dp),
                                ) {
                                    Icon(Icons.Outlined.DeleteOutline, contentDescription = "Delete conversation", modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
        },
    ) {
        NavHost(
            navController = navController,
            startDestination = ForosRoute.CHAT,
        ) {
            composable(ForosRoute.CHAT) {
                ChatScreen(
                    viewModel = chatViewModel,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                    onOpenModels = { navigateTo(ForosRoute.MODELS) },
                    onOpenTerminal = { navigateTo(ForosRoute.TERMINAL) },
                    onOpenImageEditorWithUri = { uri ->
                        pendingEditorImageUri = uri
                        navigateTo(ForosRoute.IMAGE_EDIT)
                    },
                )
            }
            composable(ForosRoute.TERMINAL) {
                TerminalScreen(
                    viewModel = terminalViewModel,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                )
            }
            composable(ForosRoute.IMAGE_EDIT) {
                ImageEditorScreen(
                    viewModel = imageEditorViewModel,
                    initialImageUri = pendingEditorImageUri,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                    onOpenModels = { navigateTo(ForosRoute.MODELS) },
                )
            }
            composable(ForosRoute.MODELS) {
                ModelsScreen(
                    viewModel = modelsViewModel,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                    onOpenDownloads = { navigateTo(ForosRoute.DOWNLOADS) },
                )
            }
            composable(ForosRoute.INTEGRATIONS) {
                IntegrationsScreen(
                    viewModel = integrationsViewModel,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                )
            }
            composable(ForosRoute.DOWNLOADS) {
                DownloadsScreen(
                    viewModel = modelsViewModel,
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                )
            }
            composable(ForosRoute.SETTINGS) {
                SettingsScreen(
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                )
            }
            composable(ForosRoute.ABOUT) {
                AboutScreen(
                    onOpenDrawer = { scope.launch { drawerState.open() } },
                )
            }
        }
    }

    if (renameTarget != null) {
        val target = renameTarget!!
        var titleInput by remember(target.id) { mutableStateOf(target.title) }
        AlertDialog(
            onDismissRequest = { renameTarget = null },
            title = { Text("Rename Conversation") },
            text = {
                OutlinedTextField(
                    value = titleInput,
                    onValueChange = { titleInput = it },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        chatViewModel.renameConversation(target.id, titleInput)
                        renameTarget = null
                    },
                ) {
                    Text("Save")
                }
            },
            dismissButton = {
                TextButton(onClick = { renameTarget = null }) { Text("Cancel") }
            },
        )
    }
}
